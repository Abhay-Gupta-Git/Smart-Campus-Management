const Class = require("../models/CampusClass");
const Room = require("../models/Room");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const Notification = require("../models/Notification");
const Log = require("../models/ActivityLog");
const {runTransaction,lockRoomReference,lockUserReference,lockStudentReferences} = require("../utils/transactions");
const {isValidTime,weekdayForDate} = require("../utils/scheduleAvailability");
const {today,shift,occurrence} = require("../services/calendar");
const {loadRange,snapshot,board,options,conflicts} = require("../services/daySchedule");
const {id} = require("./termController");
const respond = require("../utils/respondError");
const valid = (start,end) => isValidTime(start) && isValidTime(end) && start < end;
async function availability(req,res) {
  const {date,startTime,endTime} = req.query;
  if (!weekdayForDate(date) || !valid(startTime,endTime)) return res.status(400).json({message:"Choose a valid date and interval."});
  try {
    const data = await snapshot(date,null);
    return res.json({date,metrics:req.user.role==="admin"?require("../services/daySchedule").metrics(data):undefined,rooms:board(data,{startTime,endTime})});
  } catch(e) {return respond(res,e,"Availability","Cannot load room schedule.");}
}
function visible(c,user) {
  return user.role==="admin" || (user.role==="faculty" && String(c.faculty)===user.id) ||
    (user.role==="student" && c.enrolledStudents.some(s=>String(s)===user.id));
}
async function roomWeek(req,res) {
  const {date}=req.query;
  if(!weekdayForDate(date)||date>"9999-12-24"||!id(req.params.id))return res.status(400).json({message:"Invalid date or room."});
  try {
    const dates=Array.from({length:7},(_,i)=>shift(date,i));
    const range=await loadRange(dates,null);
    const days=[];
    for(const d of dates){
      const data=await snapshot(d,null,range);
      const room=data.byRoom.get(req.params.id);
      if(!room)return res.status(404).json({message:"Room unavailable."});
      const periods=room.periods.map(p=>({startTime:p.startTime,endTime:p.endTime,status:p.status,
        subject:p.status==="Class"&&visible(p,req.user)?p.courseCode+" / "+p.section:undefined}));
      days.push({date:d,periods,gaps:require("../services/daySchedule").free(periods)});
    }
    return res.json({days});
  }catch(e){return respond(res,e,"Room calendar","Cannot read week.");}
}

async function calendar(req,res) {
  const {date} = req.query;
  if (!weekdayForDate(date) || date>"9999-12-24") return res.status(400).json({message:"Invalid date."});
  try {
    const events = [];
    const dates=Array.from({length:7},(_,i)=>shift(date,i));
    const range=await loadRange(dates,null);
    for (const d of dates) {
      const data = await snapshot(d,null,range);
      for (const c of data.classes) {
        const active = occurrence(c,d);
        if (!active && !c.changes?.some(x=>x.date===d)) continue;
        const e = active || {...c,...c.changes.find(x=>x.date===d)};
        if(!visible(e,req.user))continue;
        const r = data.byRoom.get(String(e.room));
        events.push({version:c.__v,date:d,id:c._id,subject:c.courseCode+" / "+(c.displaySection||c.section),title:c.courseName,
          term:c.term?.name,department:c.department,group:c.studyGroup?.code,program:c.studyGroup?.program,faculty:e.faculty,kind:active?.kind||"cancel",
          startTime:e.startTime,endTime:e.endTime,room:r?.name,building:r?.building,floor:r?.floor,floorLabel:r?.floorLabel,capacity:r?.capacity,historicalFields:r?.historicalFields,
          issues:active?conflicts(data,e):[]});
      }
    }
    const faculty = await User.find({_id:{$in:[...events.map(e=>e.faculty),...range.absences.map(a=>a.faculty)]}}).select("name").lean();
    const names = new Map(faculty.map(u=>[String(u._id),u.name]));
    for (const e of events) e.faculty = names.get(String(e.faculty));
    const absences=req.user.role==="admin"?range.absences.map(a=>({
      id:a._id,date:a.date,startTime:a.startTime,endTime:a.endTime,
      faculty:names.get(String(a.faculty)),classId:range.classes.find(c=>String(c.faculty)===String(a.faculty))?._id
    })):[];
    res.json({absences,events:events.sort((a,b)=>(a.date+a.startTime).localeCompare(b.date+b.startTime))});
  } catch(e) {return respond(res,e,"Calendar","Cannot read calendar.");}
}

async function repairChoices(c,existing,request,session) {
  const {date,lookAhead}=request;
  const dates=Array.from({length:lookAhead+1},(_,i)=>shift(date,i));
  const range=await loadRange(dates,session);
  const marked=new Set(await Attendance.distinct("date",{campusClass:c._id,date:{$in:dates}}).session(session));
  const choices=[];
  for (const target of dates) {
    // Never replace a separate weekly meeting or an explicit exception.
    if (target!==date && (marked.has(target) || c.changes.some(x=>x.date===target) ||
        occurrence(c.toObject(),target))) continue;
    const schedule=await snapshot(target,session,range);
    const ranked=options(schedule,existing||c,request);
    for(const slot of ranked.slice(0,lookAhead?3:12)) choices.push({...slot,date:target,
      disruption:existing?{days:dates.indexOf(target),minutes:slot.distance,roomChanged:!slot.sameRoom,students:c.enrolledStudents.length}:undefined});
  }
  return choices;
}

async function change(req,res) {
  const {date,kind,startTime,endTime,duration,building,equipment,choice,version,lookAhead=0} = req.body || {};
  if (!Number.isInteger(lookAhead) || lookAhead<0 || lookAhead>7 || (lookAhead && kind!=="move") ||
    (lookAhead && typeof date==="string" && date>"9999-12-24") ||
    (equipment!==undefined && (!Array.isArray(equipment)||equipment.length>20||equipment.some(v=>typeof v!=="string"||v.length>100))) ||
    !id(req.params.id) || !weekdayForDate(date) || date < today() || !["move","extra","cancel"].includes(kind) ||
    (kind!=="cancel" && (!valid(startTime,endTime) || !Number.isInteger(duration) || duration<5 || duration>480)))
    return res.status(400).json({message:"Check date, time window and duration (5–480 minutes)."});
  try {
    const result = await runTransaction(async session => {
      const c = await Class.findById(req.params.id).session(session);
      if (!c || !visible(c,req.user)) return {code:403,message:"No access to this class."};
      const existing = occurrence(c.toObject(),date);
      if (req.user.role!=="admin" && kind!=="extra" && !(kind==="cancel" && existing?.kind==="extra"))
        return {code:403,message:"Only administrators can modify regular lectures."};
      if (kind==="cancel" && (version??null)!==(c.__v??null)) return {message:"Schedule changed. Refresh the calendar before cancelling."};
      if (kind==="extra" ? !!existing : !existing) return {message:"Select a different date. One meeting per class per day is supported."};
      if (await Attendance.exists({campusClass:c._id,date}).session(session)) return {message:"Attendance already recorded."};
      let selected;
      if (kind!=="cancel") {
        const choices=await repairChoices(c,existing,{date,lookAhead,startTime,endTime,duration,building,equipment},session);
        if (!choice) return {choices,version:c.__v,message:choices.length?undefined:"No eligible room and time. Check teaching days, equipment and shared schedules.",code:200};
        selected = choices.find(s=>s.date===(choice.date??date) && s.room===choice.room && s.startTime===choice.startTime && s.endTime===choice.endTime);
        if (!selected || version!==c.__v) return {message:"Schedule changed. Search again."};
      }
      if(existing?.faculty && String(existing.faculty)!==String(c.faculty) &&
        !await lockUserReference(User,existing.faculty,"faculty",session))throw Error("Missing substitute");
      if (!await lockUserReference(User,c.faculty,"faculty",session) || !await lockStudentReferences(User,c.enrolledStudents,session))
        throw new Error("Invalid class references");
      const roomIds = new Set([existing?.room,selected?.room].filter(Boolean).map(String));
      for (const room of [...roomIds].sort()) if (!await lockRoomReference(Room,room,session)) throw new Error("Missing room");
      const previousRequirements=c.changes.find(x=>x.date===date)?.requirements||[];
      c.changes = c.changes.filter(x=>x.date!==date);
      const target=selected?.date||date;
      if(target!==date) {
        c.changes.push({date,kind:"cancel",room:existing.room,startTime:existing.startTime,endTime:existing.endTime});
      }
      c.changes.push({date:target,kind,faculty:existing?.faculty,requirements:[...new Set([...previousRequirements,...(equipment||[])])],room:selected?.room||existing.room,startTime:selected?.startTime||existing.startTime,endTime:selected?.endTime||existing.endTime});
      await c.save({session});
      const title = {move:"Lecture rescheduled",cancel:"Lecture cancelled",extra:"Extra lecture"}[kind];
      const message = [c.courseCode,c.section,target===date?date:date+" to "+target,selected?.startTime||existing.startTime,selected?.label].join(" ").trim();
      const event = {entityType:"class",entityId:c._id};
      await Log.create([{...event,actor:req.user.id,action:title,summary:message}],{session});
      await Notification.insertMany([...new Set([c.faculty,existing?.faculty,...c.enrolledStudents].filter(Boolean).map(String))].map(recipient=>({...event,recipient,title,message,targetPage:"Classes"})),{session});
      return {saved:true,date:target};
    });
    return res.status(result.code || (result.message?409:200)).json(result);
  } catch(e) {return respond(res,e,"Occurrence","Cannot save class change.");}
}
module.exports = {availability,calendar,change,roomWeek};
