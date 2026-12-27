const crypto = require("node:crypto");
const Room = require("../models/Room");
const Booking = require("../models/Booking");
const Complaint = require("../models/Complaint");
const User = require("../models/User");
const CampusClass = require("../models/CampusClass");
const ActivityLog = require("../models/ActivityLog");
const Notification = require("../models/Notification");
const { parse, allocate } = require("../services/allocation");
const { weekdays, weekdayForDate } = require("../utils/scheduleAvailability");
const { runTransaction } = require("../utils/transactions");
const respondError = require("../utils/respondError");
const Term = require("../models/Term");
const Draft = require("../models/ScheduleDraft");
const {id,meets} = require("./termController");
const {today} = require("../services/calendar");
const key = crypto.randomBytes(32);

async function plan(rows,session) {
  const users = await User.find({email:{$in:rows.flatMap(r => [r.faculty,...r.students])}})
    .select("email department role").session(session).lean();
  const rooms = await Room.find().select("name building type facilities equipment capacity available maintenanceHold blocks opens closes archived").session(session).lean();
  const holds = new Set((await Complaint.distinct("room",{status:{$ne:"Closed"}}).session(session)).map(String));
  const classes = await CampusClass.find({$or:[
    {day:{$in:rows.map(r => r.day)}},{courseCode:{$in:rows.map(r => r.courseCode)}},{day:{$nin:weekdays}},{"changes.date":{$gte:today()}}
  ]}).sort({_id:1}).session(session).lean();
  const bookings = await Booking.find({status:"Approved",date:{$gte:today()}})
    .select("room date startTime endTime").session(session).lean();
  for (const b of bookings) b.day = weekdayForDate(b.date);
  if (bookings.some(b => !b.day) || classes.some(c => !weekdays.includes(c.day))) return null;
  const absences=await require("../models/FacultyBlock").find({faculty:{$in:users.filter(u=>u.role==="faculty").map(u=>u._id)},date:{$gte:today()},cancelledAt:null}).session(session).lean();
  for(const a of absences)a.day=weekdayForDate(a.date);
  const original = rows[0].original;
  return allocate(rows,{users,rooms,holds,absences,classes:original ? classes.filter(c => !c._id.equals(original._id)) : classes,bookings});
}

async function publish(entries,actor,session,original) {
  // Write common resources inside the snapshot so competing commits trigger a retry.
  const ids = [...new Set(entries.flatMap(e => [e.faculty,...e.enrolledStudents]))];
  await User.updateMany({_id:{$in:ids}},{$inc:{referenceVersion:1}},{session});
  await Room.updateMany({_id:{$in:entries.map(e => e.room)}},{$inc:{referenceVersion:1}},{session});
  const docs = original ? [await CampusClass.findByIdAndUpdate(original._id,
    {$set:{room:entries[0].room},$inc:{__v:1}},{session,new:true})] : await CampusClass.insertMany(entries,{session});
  const notifications = [];
  const history = [];
  for (const doc of docs) {
    const summary = doc.courseCode+" / "+doc.section+" · "+doc.day+" "+doc.startTime+"–"+doc.endTime;
    const event = {entityType:"class",entityId:doc._id};
    history.push({...event,actor,action:original ? "Room reassigned" : "Timetable published",
      summary:original ? summary+" "+original.room+" → "+doc.room : summary});
    for (const recipient of [doc.faculty,...doc.enrolledStudents]) {
      notifications.push({...event,recipient,title:original ? "Classroom changed" : "New class scheduled",message:summary,targetPage:"Classes"});
    }
  }
  await ActivityLog.insertMany(history,{session});
  await Notification.insertMany(notifications,{session});
}

module.exports = async function allocation(req,res) {
  const {csv,confirmation,repair,term,draft} = req.body || {};
  if ((term !== undefined && !id(term)) || (draft !== undefined && !id(draft)) || (repair && (term || draft)))
    return res.status(400).json({message:"Invalid term or draft."});
  const input = parse(csv);
  if (repair !== undefined ? (typeof repair !== "string" || !/^[a-f0-9]{24}$/.test(repair) || csv !== undefined) : !input)
    return res.status(400).json({message:"Use the template with 1–100 rows or select one class to move."});
  try {
    const result = await runTransaction(async session => {
      let rows = input;
      if (draft && (!term || !await Draft.exists({_id:draft,owner:req.user.id,term,csv,status:"Draft"}).session(session)))
        return {message:"Draft already published or changed. Save a new version."};
      if (term) {
        const calendar = await Term.findOne({_id:term,active:true}).session(session).lean();
        if (!calendar) return {message:"Term inactive."};
        rows = input.map(row => ({...row,term:calendar,error:row.error || (!meets(calendar,row) ? "Outside teaching calendar" : undefined)}));
        const groups=await require("../models/StudyGroup").find({term,code:{$in:rows.map(r=>r.students[0]?.slice(1)).filter(Boolean)}}).session(session).lean();
        if(groups.length){
          const members=await User.find({_id:{$in:groups.flatMap(g=>g.students)},role:"student"}).select("email").session(session).lean();
          const emails=new Map(members.map(m=>[String(m._id),m.email]));
          for(const row of rows){
            const group=groups.find(g=>row.students.length===1 && row.students[0]==="#"+g.code);
            if(!group)continue;
            row.students=group.students.map(s=>emails.get(String(s)));
            if(row.students.includes(undefined)||row.students.length>+row.capacity)row.error="Group membership missing or exceeds configured size";
            row.studyGroup={code:group.code,program:group.program,department:group.department};
          }
        }
      }
      if (repair) {
        const original = await CampusClass.findById(repair).session(session).lean();
        if (!original) return {message:"Class no longer exists."};
        const people = await User.find({_id:{$in:[original.faculty,...original.enrolledStudents]}}).select("email").session(session).lean();
        const emails = new Map(people.map(u => [String(u._id),u.email]));
        const faculty = emails.get(String(original.faculty));
        const students = original.enrolledStudents.map(id => emails.get(String(id)));
        if (!faculty || students.includes(undefined)) return {message:"Missing faculty or student account."};
        rows = [{...original,original,line:1,faculty,students,room:"",capacity:Math.max(original.maxEnrollment,students.length),
          type:original.requiredType,equipment:original.requiredEquipment || []}];
      }
      const started=performance.now();
      const results = await plan(rows,session);
      if (!results) return {message:"Correct invalid dates or weekdays in existing schedules first."};
      const token = crypto.createHmac("sha256",key).update(JSON.stringify([req.user.id,csv,repair,term,draft,results])).digest("hex");
      const entries = results.filter(x => x.entry).map(x => x.entry);
      if (confirmation !== undefined) {
        if (!entries.length || confirmation !== token) return {message:"Preview expired or allocations changed. Preview again."};
        if (term) {
          if (!(await Term.updateOne({_id:term,active:true},{$inc:{publicationCount:1}},{session,timestamps:false})).matchedCount)
            return {message:"Term changed."};
          if (draft) await Draft.updateOne({_id:draft},{$set:{status:"Published",publishedAt:new Date()}},{session});
        }
        await publish(entries,req.user.id,session,rows[0].original);
        return {published:entries.length};
      }
      return {confirmation:token, count:entries.length,elapsedMs:Math.round(performance.now()-started), results:results.map(({line,label,error,location,entry,roomCapacity,roomType}) => ({line,label,error,location,roomCapacity,roomType,day:entry?.day,start:entry?.startTime,end:entry?.endTime,seats:entry?.maxEnrollment}))};
    });
    return res.status(result.message ? 409 : 200).json(result);
  } catch (error) {
    return respondError(res,error,"Allocation","Unable to calculate or publish schedule.");
  }
};
