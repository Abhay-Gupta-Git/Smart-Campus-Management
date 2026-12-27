const Class=require("../models/CampusClass");
const Draft=require("../models/ScheduleDraft");
const Attendance=require("../models/Attendance");
const Notification=require("../models/Notification");
const {today,shift}=require("./calendar");
const {weekdayForDate}=require("../utils/scheduleAvailability");

async function replacement({replace,term,effective,actor},session){
  if(!weekdayForDate(effective)||effective<today())return {message:"Choose an effective date today or later."};
  const previous=await Draft.findOne({_id:replace,owner:actor,term,status:"Published"}).session(session).lean();
  if(!previous)return {message:"The source publication has changed."};
  const classes=await Class.find({publication:replace}).sort({_id:1}).session(session).lean();
  if(!classes.length)return {message:"Only tracked publications support replacement."};
  if(classes.some(c=>effective<c.term.start||effective>c.term.end))return {message:"Effective date outside the source term."};
  if(classes.some(c=>c.changes.some(x=>x.date>=effective)))return {message:"Future exceptions exist. Choose a later effective date."};
  if(await Attendance.exists({campusClass:{$in:classes.map(c=>c._id)},date:{$gte:effective}}).session(session))
    return {message:"Attendance would be affected. Choose a later effective date."};
  return {classes,before:classes.map(c=>({id:c._id,updatedAt:c.updatedAt,label:c.courseCode+" / "+(c.displaySection||c.section),
    slot:c.day+" "+c.startTime+"-"+c.endTime,room:c.room})),effective};
}
async function supersede(source,draft,replace,session){
  const end=shift(source.effective,-1);
  await Class.updateMany({publication:replace},{$set:{"term.end":end,supersededBy:draft},$inc:{__v:1}},{session});
  await Draft.updateOne({_id:replace},{$set:{status:"Superseded",supersededBy:draft}},{session});
  const recipients=new Set(source.classes.flatMap(c=>[c.faculty,...c.enrolledStudents]).map(String));
  await Notification.insertMany([...recipients].map(recipient=>({recipient,title:"Timetable replaced",message:"Check the calendar from "+source.effective,
    targetPage:"Classes",entityType:"class"})),{session});
}
module.exports={replacement,supersede};
