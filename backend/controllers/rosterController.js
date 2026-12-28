const Attendance=require("../models/Attendance");
const Class=require("../models/CampusClass");
const User=require("../models/User");
const Notification=require("../models/Notification");
const Log=require("../models/ActivityLog");
const {occurrence}=require("../services/calendar");
const {runTransaction,lockStudentReferences}=require("../utils/transactions");
const {weekdayForDate}=require("../utils/scheduleAvailability");
const {id}=require("./termController");
const respond=require("../utils/respondError");

async function roster(req,res){
  const date=req.query.date;
  const write=req.method==="POST";
  const marks=req.body?.marks;
  if(!weekdayForDate(date)||!id(req.params.id)||(write&&(!Array.isArray(marks)||!marks.length||marks.length>1000||
    marks.some(m=>!id(m?.student)||!["present","absent","late"].includes(m.status))||
    new Set(marks.map(m=>m.student)).size!==marks.length)))return res.status(400).json({message:"Invalid class, date or attendance list."});
  try{
    const result=await runTransaction(async session=>{
      const campusClass=req.params.id;
      const c=await Class.findById(campusClass).session(session).lean();
      const meeting=c&&occurrence(c,date);
      if(!meeting||(req.user.role!=="admin"&&String(meeting.faculty)!==req.user.id))return {message:"No assigned meeting on this date."};
      const members=new Set(c.enrolledStudents.map(String));
      const saved=await Attendance.find({campusClass,date}).select("student status updatedAt").session(session).lean();
      const existing=new Map(saved.map(r=>[String(r.student),r]));
      if(!write){
        const users=await User.find({_id:{$in:c.enrolledStudents},role:"student"}).select("name studentId").sort({name:1}).session(session).lean();
        return {version:c.__v,students:users.map(u=>({...u,status:existing.get(String(u._id))?.status,updatedAt:existing.get(String(u._id))?.updatedAt}))};
      }
      if(c.__v!==req.body.version||marks.some(m=>!members.has(m.student)||existing.get(m.student)?.updatedAt?.toISOString()!==m.updatedAt))
        return {message:"Attendance or enrollment changed. Reload the roster."};
      const changes=marks.filter(m=>existing.get(m.student)?.status!==m.status);
      if(!changes.length)return {saved:0};
      if(!await lockStudentReferences(User,changes.map(m=>m.student),session))throw Error("Invalid enrollment");
      await Class.updateOne({_id:campusClass},{$inc:{referenceVersion:1}},{session});
      await Attendance.bulkWrite(changes.map(({student,status})=>({updateOne:{
        filter:{campusClass,date,student},update:{$set:{status,markedBy:req.user.id}},upsert:true
      }})),{session});
      await Notification.insertMany(changes.map(m=>({recipient:m.student,title:"Attendance recorded",message:[c.courseCode,date,m.status].join(" "),targetPage:"Attendance"})),{session});
      await Log.create([{actor:req.user.id,entityType:"class",entityId:campusClass,action:"Attendance recorded",summary:[c.courseCode,date,changes.length,"marks updated"].join(" ")}],{session});
      return {saved:changes.length};
    });
    return res.status(result.message?409:200).json(result);
  }catch(e){return respond(res,e,"Bulk attendance","Unable to update roster.");}
}
async function summary(req,res){
  try{
    const {today,shift}=require("../services/calendar");
    const records=await Attendance.find({student:req.user.id}).select("campusClass status date").sort({date:-1}).populate("campusClass","courseCode courseName").lean();
    const scheduled=await Class.find({enrolledStudents:req.user.id}).select("courseCode day term changes roomHistory").lean();
    const marked=new Set(records.map(r=>String(r.campusClass?._id)+"/"+r.date));
    const start=today();
    const subjects=new Map();
    for(const r of records){
      const code=r.campusClass?.courseCode||"Unassigned";
      const item=subjects.get(code)||{code,title:r.campusClass?.courseName||"",attended:0,total:0,recent:[],remaining:0};
      if(item.recent.length<5)item.recent.push(r.status);
      item.total++;
      if(["present","late"].includes(r.status))item.attended++;
      subjects.set(code,item);
    }
    for(const c of scheduled){
      const item=subjects.get(c.courseCode);
      if(!item)continue;
      for(let i=1;i<=90;i++){
        const date=shift(start,i);
        if(c.term&&date>c.term.end)break;
        if(!marked.has(String(c._id)+"/"+date)&&occurrence(c,date))item.remaining++;
      }
    }
    res.json({subjects:[...subjects.values()]});
  }catch(e){return respond(res,e,"Attendance summary","Unable to read summary.");}
}
module.exports={roster,summary};
