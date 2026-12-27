const Room = require("../models/Room");
const Booking = require("../models/Booking");
const CampusClass = require("../models/CampusClass");
const Notification=require("../models/Notification");
const ActivityLog = require("../models/ActivityLog");
const {runTransaction} = require("../utils/transactions");
const {weekdayForDate,isValidTime,blocked} = require("../utils/scheduleAvailability");
const respondError = require("../utils/respondError");

module.exports = async function manageBlock(req,res) {
  const {date,startTime,endTime,cancel,confirm} = req.body || {};
  const day = weekdayForDate(date);
  const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
  const room = req.params.id;
  if (!validId(room) || (cancel !== undefined ? !validId(cancel) :
    !day || date < require("../services/calendar").today() || !isValidTime(startTime) || !isValidTime(endTime) || startTime >= endTime))
    return res.status(400).json({message:"Check room, date and time range."});
  try {
    const result = await runTransaction(async session => {
      const doc = await Room.findById(room).session(session);
      if (!doc) return {message:"Room no longer exists."};
      let slot;
      if (cancel) {
        slot = doc.blocks.id(cancel);
        if (!slot || slot.cancelledAt) return {message:"No active block found."};
        slot.cancelledAt = new Date();
      } else {
        slot = {date,startTime,endTime};
        if (blocked({blocks:doc.blocks},slot)) return {message:"Maintenance already scheduled."};
        const range = {room,startTime:{$lt:endTime},endTime:{$gt:startTime}};
        const {dayEvents,onDate} = require("../services/calendar");
        const classes = dayEvents(await CampusClass.find(onDate(date)).select("courseCode section room day term changes startTime endTime").sort({_id:1}).session(session).lean(),date)
          .filter(c => String(c.room) === room && c.startTime < endTime && c.endTime > startTime)
          .map(({_id,courseCode,section,startTime,endTime}) => ({_id,courseCode,section,startTime,endTime}));
        const bookings = await Booking.find({...range,date,status:{$in:["Pending","Approved"]}}).select("startTime endTime status").sort({_id:1}).session(session).lean();
        const impact = {room,...slot,classes,bookings};
        if (confirm === undefined) return {impact};
        if (confirm !== JSON.stringify(impact)) return {message:"Impact changed. Preview again."};
        const recipients=new Set();
        for (const c of await CampusClass.find({_id:{$in:classes.map(c=>c._id)}}).select("faculty enrolledStudents").session(session).lean()) {
          for(const who of [c.faculty,...c.enrolledStudents]) recipients.add(String(who));
        }
        for (const b of await Booking.find({_id:{$in:bookings.map(b=>b._id)}}).select("bookedBy").session(session).lean()) recipients.add(String(b.bookedBy));
        if (recipients.size) await Notification.insertMany([...recipients].map(recipient=>({recipient,title:"Room maintenance affects your schedule",
          message:[doc.building,doc.name,date,startTime,endTime,"Check your schedule for updates."].join(" "),entityType:"room",entityId:room,targetPage:"Classrooms"})),{session});
        doc.blocks.push(slot);
      }
      await doc.save({session});
      await ActivityLog.create([{actor:req.user.id,action:cancel?"Maintenance cancelled":"Maintenance scheduled",
        entityType:"room",entityId:room,summary:[doc.building,doc.name,slot.date,slot.startTime,slot.endTime].join(" ")}],{session});
      return {saved:true};
    });
    return res.status(result.message ? 409 : 200).json(result);
  } catch(error) { return respondError(res,error,"Maintenance","Unable to update maintenance."); }
};
