const Class=require("../models/CampusClass");
const Booking=require("../models/Booking");
const Room=require("../models/Room");
const User=require("../models/User");
const Attendance=require("../models/Attendance");
const Log=require("../models/ActivityLog");
const Notification=require("../models/Notification");
const {snapshot}=require("../services/daySchedule");
const {occurrence,today,clock,minutes}=require("../services/calendar");
const {intervalsOverlap,weekdayForDate}=require("../utils/scheduleAvailability");
const {runTransaction,lockRoomReference,lockUserReference}=require("../utils/transactions");
const {id}=require("./termController");
const respond=require("../utils/respondError");
const overlaps=(a,b)=>intervalsOverlap(a.startTime,a.endTime,b.startTime,b.endTime);

async function record(req,session,entityType,entityId,action,summary,recipients){
  const event={entityType,entityId};
  await Log.create([{...event,action,summary,actor:req.user.id}],{session});
  await Notification.insertMany([...new Set(recipients.map(String))].map(recipient=>({
    ...event,recipient,title:action,message:summary,targetPage:entityType==="class"?"Classes":"Room bookings"
  })),{session});
}
function handler(work){
  return async (req,res)=>{
    if(!id(req.params.id)||!req.body)return res.status(400).json({message:"Invalid repair request."});
    try{
      const result=await runTransaction(session=>work(req,session));
      return res.status(result.message?409:200).json(result);
    }catch(error){return respond(res,error,"Repair","Could not complete repair.");}
  };
}

exports.substitute=handler(async (req,session)=>{
  const {date,faculty,version}=req.body;
  if(!weekdayForDate(date)||date<today())return {message:"Choose an upcoming date."};
  const c=await Class.findById(req.params.id).session(session);
  const event=c&&occurrence(c.toObject(),date);
  if(!event||await Attendance.exists({campusClass:c._id,date}).session(session))
    return {message:"No eligible lecture or attendance already recorded."};
  const data=await snapshot(date,session);
  const assigned=await Class.distinct("faculty",{courseCode:c.courseCode,department:c.department||null}).session(session);
  const people=await User.find({_id:{$in:assigned},role:"faculty"}).select("name").session(session).lean();
  const reservations=await Booking.find({date,status:"Approved",bookedBy:{$in:assigned}}).session(session).lean();
  const choices=[];
  for(const person of people){
    const key=String(person._id);
    if(key===String(event.faculty))continue;
    const teaching=data.events.filter(e=>String(e.faculty)===key);
    if(teaching.some(e=>overlaps(event,e))||data.absences.some(a=>String(a.faculty)===key&&overlaps(event,a))||
      reservations.some(b=>String(b.bookedBy)===key&&overlaps(event,b)))continue;
    choices.push({id:key,name:person.name,minutes:teaching.reduce((n,e)=>n+minutes(e.endTime)-minutes(e.startTime),0)});
  }
  choices.sort((a,b)=>a.minutes-b.minutes||a.id.localeCompare(b.id));
  if(faculty===undefined)return {choices,version:c.__v};
  const person=choices.find(p=>p.id===faculty);
  if(!person||version!==c.__v)return {message:"Assignment changed. Check substitutes again."};
  for(const teacher of new Set([String(event.faculty),faculty].sort()))
    if(!await lockUserReference(User,teacher,"faculty",session))throw Error("Faculty missing");
  if(!await lockRoomReference(Room,event.room,session))throw Error("Room missing");
  const change=c.changes.find(x=>x.date===date);
  if(change)change.faculty=faculty;
  else c.changes.push({date,faculty,kind:"substitute",room:event.room,startTime:event.startTime,endTime:event.endTime});
  await c.save({session});
  await record(req,session,"class",c._id,"Teaching assignment changed",
    [c.courseCode,date,event.startTime,person.name].join(" "),[event.faculty,faculty,...c.enrolledStudents]);
  return {saved:true};
});

exports.booking=handler(async (req,session)=>{
  const b=await Booking.findById(req.params.id).session(session);
  if(!b||b.date<today()||!["Pending","Approved"].includes(b.status))return {message:"Select a pending or approved upcoming reservation."};
  const {choice,version}=req.body;
  const data=await snapshot(b.date,session);
  const source=data.byRoom.get(String(b.room));
  if(!source)return {message:"Original room unavailable."};
  const other=await Booking.find({_id:{$ne:b._id},date:b.date,bookedBy:b.bookedBy,status:"Approved"}).session(session).lean();
  const owner=String(b.bookedBy);
  const busy=[...other,...data.events.filter(e=>String(e.faculty)===owner||e.enrolledStudents.some(s=>String(s)===owner)),
    ...data.absences.filter(a=>String(a.faculty)===owner)];
  const duration=minutes(b.endTime)-minutes(b.startTime);
  const choices=[];
  const required=b.requirements||{type:source.type,capacity:source.capacity,equipment:source.equipment};
  for(const r of data.byRoom.values()){
    if(r.type!==required.type||r.capacity<required.capacity||required.equipment.some(k=>!r.equipment.includes(k)))continue;
    for(let offset=-240;offset<=240;offset+=15){
      const start=minutes(b.startTime)+offset;
      if(start<0||start+duration>=1440||(!offset&&r.id===source.id))continue;
      const slot={startTime:clock(start),endTime:clock(start+duration)};
      if(busy.some(p=>overlaps(p,slot))||r.periods.some(p=>String(p._id)!==b.id&&overlaps(p,slot)))continue;
      choices.push({...slot,room:r.id,label:r.building+" / "+r.name,delay:Math.abs(offset),capacity:r.capacity});
    }
  }
  choices.sort((a,b)=>a.delay-b.delay||a.capacity-b.capacity||a.room.localeCompare(b.room));
  const options=choices.slice(0,12);
  if(!choice)return {choices:options,version:b.updatedAt.toISOString(),required};
  const selected=options.find(s=>choice.room===s.room&&choice.startTime===s.startTime);
  if(!selected||version!==b.updatedAt.toISOString())return {message:"Reservation changed. Preview again."};
  for(const room of new Set([source.id,selected.room].sort()))
    if(!await lockRoomReference(Room,room,session))throw Error("Room missing");
  await User.updateOne({_id:b.bookedBy},{$inc:{referenceVersion:1}},{session});
  b.previousSlots.push({room:b.room,date:b.date,startTime:b.startTime,endTime:b.endTime,changedAt:new Date()});
  b.requirements=required;
  b.room=selected.room;b.startTime=selected.startTime;b.endTime=selected.endTime;
  await b.save({session});
  await record(req,session,"booking",b._id,"Reservation moved",
    [b.status,b.date,b.startTime,b.endTime,selected.label].join(" "),[owner]);
  return {saved:true};
});
