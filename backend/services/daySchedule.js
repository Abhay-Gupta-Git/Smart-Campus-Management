const Room = require("../models/Room");
const Booking = require("../models/Booking");
const Complaint = require("../models/Complaint");
const Class = require("../models/CampusClass");
const {onDate,dayEvents,minutes,clock,teaches} = require("./calendar");
const {intervalsOverlap,equipmentHasFault} = require("../utils/scheduleAvailability");

async function loadRange(dates,session) {
  const rooms = await Room.find().select("building name type floor floorLabel capacity equipment facilities maintenanceHold available history blocks archived opens closes buildingOpens buildingCloses").sort({building:1,floor:1,name:1}).session(session).lean();
  const holds = new Set((await Complaint.distinct("room",{blocksRoom:{$ne:false},status:{$ne:"Closed"}}).session(session)).map(String));
  const classes = await Class.find({$or:dates.flatMap(date=>onDate(date).$or)}).session(session).lean();
  const bookings = await Booking.find({date:{$in:dates},status:"Approved"}).select("date room startTime endTime").session(session).lean();
  const absences=await require("../models/FacultyBlock").find({date:{$in:dates},cancelledAt:null}).session(session).lean();
  return {rooms,holds,classes,bookings,absences};
}
async function snapshot(date,session,range) {
  const {rooms,holds,classes,bookings,absences}=range || await loadRange([date],session);
  const events = dayEvents(classes,date);
  const byRoom = new Map();
  for (const item of rooms) {
    const room=require("./infrastructure").asOf(item,date);
    const key = String(room._id);
    const restrictions = (room.blocks || []).filter(b => !b.cancelledAt && b.date === date).map(b => ({...b,status:"Maintenance"}));
    if (room.buildingOpens) restrictions.push({startTime:"00:00",endTime:room.buildingOpens,status:"Closed"});
    if (room.buildingCloses) restrictions.push({startTime:room.buildingCloses,endTime:"24:00",status:"Closed"});
    if (room.opens) restrictions.push({startTime:"00:00",endTime:room.opens,status:"Closed"});
    if (room.closes) restrictions.push({startTime:room.closes,endTime:"24:00",status:"Closed"});
    if (!room.available || room.archived || (!room.conditionRecorded&&holds.has(key)) || room.maintenanceHold || equipmentHasFault(room))
      restrictions.push({startTime:"00:00",endTime:"24:00",status:room.available?"Maintenance":"Closed"});
    byRoom.set(key,{id:key,name:room.name,building:room.building,floor:room.floor,floorLabel:room.floorLabel,historicalFields:room.historicalFields,capacity:room.capacity,type:room.type,
      equipment:[...new Set([...(room.facilities||[]),...(room.equipment||[]).filter(e=>e.status==="Working").map(e=>e.type)])],
      periods:restrictions});
  }
  for (const b of bookings) if (b.date===date) byRoom.get(String(b.room))?.periods.push({...b,status:"Reserved"});
  for (const e of events) byRoom.get(String(e.room))?.periods.push({...e,status:"Class"});
  for (const r of byRoom.values()) r.periods.sort((a,b)=>a.startTime.localeCompare(b.startTime));
  return {date,byRoom,events,classes,absences:absences.filter(a=>a.date===date)};
}
const overlaps = (a,b) => intervalsOverlap(a.startTime,a.endTime,b.startTime,b.endTime);
function free(periods) {
  const gaps = [];
  let start = "00:00";
  for (const p of periods) {
    if (p.startTime > start) gaps.push([start,p.startTime]);
    if (p.endTime > start) start = p.endTime;
  }
  if (start < "24:00") gaps.push([start,"24:00"]);
  return gaps;
}
function board(data,slot) {
  return [...data.byRoom.values()].map(({periods,...room}) => {
    const busy = periods.filter(p => overlaps(p,slot));
    const gaps = free(periods);
    const next = gaps.find(([a,b]) => minutes(b)-Math.max(minutes(a),minutes(slot.startTime)) >= minutes(slot.endTime)-minutes(slot.startTime));
    return {...room,status:["Closed","Maintenance","Class","Reserved"].find(s=>busy.some(p=>p.status===s)) || "Free",
      gaps,next:next && [next[0]>slot.startTime?next[0]:slot.startTime,next[1]],
      periods:periods.map(({startTime,endTime,status})=>({startTime,endTime,status}))};
  });
}
function mismatch(c,r,extra=[]) {
  if (!r) return "Missing room";
  if (r.capacity < Math.max(c.maxEnrollment,c.enrolledStudents.length)) return "Capacity";
  if (c.requiredType && r.type !== c.requiredType) return "Room type";
  const available = r.equipment.map(x=>x.toLowerCase());
  if ([...(c.requiredEquipment||[]),...extra].some(x=>!available.includes(x.toLowerCase()))) return "Equipment";
}
const same = (a,b) => String(a._id) === String(b._id);
function conflicts(data,c) {
  const r = data.byRoom.get(String(c.room));
  const errors = new Set();
  if(data.absences.some(a=>String(a.faculty)===String(c.faculty)&&overlaps(a,c)))errors.add("Faculty unavailable");
  const problem = mismatch(c,r);
  if (problem) errors.add(problem);
  for (const p of r?.periods || []) if (!same(p,c) && overlaps(p,c)) errors.add(p.status==="Class"?"Room overlap":p.status);
  if (!data.resourceIndex) {
    const index=new Map();
    for(const event of data.events) {
      for(const resource of [event.faculty,...event.enrolledStudents]){
        const key=String(resource);
        if(!index.has(key))index.set(key,[]);
        index.get(key).push(event);
      }
    }
    data.resourceIndex=index;
  }
  const busy=resource=>data.resourceIndex.get(String(resource))?.some(e=>!same(e,c)&&overlaps(c,e));
  if(busy(c.faculty))errors.add("Faculty overlap");
  if(c.enrolledStudents.some(busy))errors.add("Student overlap");
  return [...errors];
}
function options(data,c,{startTime,endTime,duration,building,equipment=[]}) {
  const students = new Set(c.enrolledStudents.map(String));
  const busy = data.events.filter(e => !same(c,e) && (String(c.faculty) === String(e.faculty) || e.enrolledStudents.some(s=>students.has(String(s)))));
  busy.push(...(data.absences||[]).filter(a=>String(a.faculty)===String(c.faculty)));
  const rooms = [...data.byRoom.values()].filter(r=>!mismatch(c,r,equipment));
  const choices = [];
  const current = data.events.find(e=>same(e,c));
  for (let m=minutes(startTime); m+duration<=minutes(endTime); m+=15) {
    const slot = {startTime:clock(m),endTime:clock(m+duration)};
    if (!teaches(c.term,data.date,slot.startTime,slot.endTime) || busy.some(e=>overlaps(e,slot))) continue;
    for (const r of rooms) {
      if (current && String(current.room)===r.id && current.startTime===slot.startTime && current.endTime===slot.endTime) continue;
      if (r.periods.some(p=>!same(p,c) && overlaps(p,slot))) continue;
      choices.push({...slot,room:r.id,label:r.building+" · "+r.name,capacity:r.capacity,
        distance:Math.abs(m-minutes(current?.startTime||(c.date?c.startTime:startTime))),preferred:r.building===building,sameRoom:r.id===String(c.room)});
    }
  }
  return choices.sort((a,b)=>a.distance-b.distance || b.sameRoom-a.sameRoom || b.preferred-a.preferred ||
    a.capacity-b.capacity || a.room.localeCompare(b.room)).slice(0,12);
}
function metrics(data) {
  let reserved=0,scheduled=0,maintenance=0,capacityMinutes=0,enrolledMinutes=0;
  const typeMinutes=new Map();
  for(const r of data.byRoom.values()) {
    for(const status of ["Class","Reserved","Maintenance"]) {
      const periods=r.periods.filter(p=>p.status===status);
      const used=1440-free(periods).reduce((sum,[a,b])=>sum+minutes(b)-minutes(a),0);
      if(status==="Reserved") reserved+=used;
      else if(status==="Maintenance") maintenance+=used;
      else {
        scheduled+=used;
        typeMinutes.set(r.type,(typeMinutes.get(r.type)||0)+used);
        for(const p of periods) {
          const duration=minutes(p.endTime)-minutes(p.startTime);
          capacityMinutes+=duration*r.capacity;
          enrolledMinutes+=duration*p.enrolledStudents.length;
        }
      }
    }
  }
  return {scheduled,reserved,maintenance,byType:Object.fromEntries(typeMinutes),
    scheduledPercent:data.byRoom.size?+(100*scheduled/(1440*data.byRoom.size)).toFixed(2):null,
    enrollmentPercent:capacityMinutes?+(100*enrolledMinutes/capacityMinutes).toFixed(2):null};
}
module.exports = {metrics,loadRange,snapshot,board,options,conflicts,free};
