const Block=require("../models/FacultyBlock");
const Class=require("../models/CampusClass");
const User=require("../models/User");
const Log=require("../models/ActivityLog");
const Notification=require("../models/Notification");
const {isValidTime,weekdayForDate,intervalsOverlap}=require("../utils/scheduleAvailability");
const {runTransaction,lockUserReference}=require("../utils/transactions");
const {today,dayEvents,onDate}=require("../services/calendar");
const {id}=require("./termController");
const respond=require("../utils/respondError");

module.exports=async function facultyBlock(req,res){
  const {date,startTime,endTime,cancel,confirm}=req.body||{};
  if(!id(req.params.id) || (cancel!==undefined?!id(cancel):!weekdayForDate(date)||date<today()||
    !isValidTime(startTime)||!isValidTime(endTime)||startTime>=endTime))
    return res.status(400).json({message:"Select a class and a valid faculty absence interval."});
  try{
    const result=await runTransaction(async session=>{
      const c=await Class.findById(req.params.id).select("faculty").session(session).lean();
      if(!c)return {message:"Class unavailable."};
      const faculty=c.faculty;
      let slot;
      if(cancel){
        slot=await Block.findOne({_id:cancel,faculty,cancelledAt:null}).session(session);
        if(!slot)return {message:"Absence no longer active."};
      }else{
        if(await Block.exists({faculty,date,cancelledAt:null,startTime:{$lt:endTime},endTime:{$gt:startTime}}).session(session))
          return {message:"An absence already covers part of this interval."};
        const classes=await Class.find({$and:[{$or:[{faculty},{"changes.faculty":faculty}]},onDate(date)]}).sort({_id:1}).session(session).lean();
        const affected=dayEvents(classes,date).filter(e=>String(e.faculty)===String(faculty)&&intervalsOverlap(startTime,endTime,e.startTime,e.endTime));
        const impact={faculty,date,startTime,endTime,lectures:affected.map(e=>({id:e._id,subject:e.courseCode+" / "+e.section,start:e.startTime,end:e.endTime}))};
        if(confirm===undefined)return {impact};
        if(confirm!==JSON.stringify(impact))return {message:"Schedule changed. Review impact again."};
        slot=new Block({faculty,date,startTime,endTime});
      }
      if(!await lockUserReference(User,faculty,"faculty",session))return {message:"Faculty account unavailable."};
      if(cancel)slot.cancelledAt=new Date();
      await slot.save({session});
      const title=cancel?"Faculty absence removed":"Faculty absence scheduled";
      const message=[slot.date,slot.startTime,slot.endTime].join(" ");
      const event={entityType:"class",entityId:c._id};
      await Log.create([{...event,actor:req.user.id,action:title,summary:message}],{session});
      await Notification.create([{...event,recipient:faculty,title,message,targetPage:"Classes"}],{session});
      return {saved:true};
    });
    return res.status(result.message?409:200).json(result);
  }catch(e){return respond(res,e,"Faculty absence","Cannot update absence.");}
};
