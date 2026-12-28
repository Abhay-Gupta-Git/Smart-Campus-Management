const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Room = require("../models/Room");
const User = require("../models/User");
const recordActivity = require("../utils/activityLog");
const { createNotifications } = require("../utils/notifications");
const { readPagination, readSearch, readSort, escapeRegex, executeListQuery } = require("../utils/pagination");
const { isValidDateString } = require("../utils/validation");
const { runTransaction, isTransactionUnsupported } = require("../utils/transactions");
const { roomMaintenanceBlock, classConflictForBooking } = require("../utils/scheduleAvailability");

// Serialize only same-organizer requests in this process. MongoDB locks still
// protect all other processes and concurrent edits.
const organizers=new Map();
const bookingStats=require("node:diagnostics_channel").channel("campus.booking");
async function bookingTransaction(id,work){
  const previous=organizers.get(id);
  const active=(previous||Promise.resolve()).catch(()=>{}).then(()=>runTransaction(work));
  organizers.set(id,active);
  try{return await active;}
  finally{if(organizers.get(id)===active)organizers.delete(id);}
}

function isValidTime(time) {
  return typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function isValidDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date &&
    date >= require("../services/calendar").today();
}

function validateDetails(details) {
  if (!details || Object.keys(details).some(k=>!["room","date","startTime","endTime","purpose"].includes(k)) || typeof details.room!=="string" || !mongoose.isValidObjectId(details.room) || !isValidDate(details.date) ||
    !isValidTime(details.startTime) || !isValidTime(details.endTime) ||
    details.startTime >= details.endTime || typeof details.purpose !== "string" ||
    !details.purpose.trim() || details.purpose.trim().length > 500) {
    return "Provide a room, valid upcoming date, start and end times, and a purpose of 1–500 characters.";
  }
  return null;
}

function conflictFilter(details, excludedId) {
  const filter = {
    room: details.room,
    date: details.date,
    status: "Approved",
    startTime: { $lt: details.endTime },
    endTime: { $gt: details.startTime },
  };
  if (excludedId) filter._id = { $ne: excludedId };
  return filter;
}

async function populatedBooking(id, session) {
  let query = Booking.findById(id).populate("room").populate("bookedBy", "name");
  if (session) query = query.session(session);
  return query;
}

function handleError(res, error, fallback) {
  if (error.code === 11000) return res.status(409).json({ message: "This booking conflicts with another request." });
  if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ message: "Booking request data is invalid." });
  if (isTransactionUnsupported(error)) {
    return res.status(503).json({ message: "Booking operations require MongoDB transaction support. Configure MongoDB as a replica set and retry." });
  }
  console.error(`${fallback}:`, error.name || "Error");
  return res.status(500).json({ message: fallback });
}

async function createBooking(req, res) {
  const validationError = validateDetails(req.body);
  if (validationError) return res.status(400).json({ message: validationError });

  try {
    const started=performance.now();
    let transactionStart,attempts=0,locked,checked;
    const result = await bookingTransaction(req.user.id,async (session) => {
      transactionStart??=performance.now();
      attempts++;
      const userLock = await User.updateOne(
        { _id: req.user.id },
        { $inc: { referenceVersion: 1 } },
        { session },
      );
      if (!userLock.matchedCount) return { status: 401, message: "Account no longer exists." };
      const room = await Room.findOneAndUpdate({_id:req.body.room},
        {$inc:{referenceVersion:1}}, {session,new:true});
      if (!room) return { status: 404, message: "Room not found." };
      locked=performance.now();
      const maintenanceBlock = await roomMaintenanceBlock(room, session, req.body);
      if (maintenanceBlock) return { status: 409, message: maintenanceBlock };
      const classConflict = await classConflictForBooking({ ...req.body, roomId: room._id, session });
      if (classConflict.conflict) return { status: 409, message: classConflict.invalidSchedule
        ? "A class in this room has invalid schedule data; the room cannot be booked until it is corrected."
        : "This time overlaps a scheduled class in the room." };

      checked=performance.now();
      const [booking] = await Booking.create([{
        requirements:{capacity:room.capacity,type:room.type,equipment:[...new Set([...room.facilities,...room.equipment.filter(e=>e.status==="Working").map(e=>e.type)])]},
        room: room._id,
        date: req.body.date,
        startTime: req.body.startTime,
        endTime: req.body.endTime,
        purpose: req.body.purpose.trim(),
        bookedBy: req.user.id,
        status: "Pending",
      }], { session });
      await require("../models/ActivityLog").create([{actor:req.user.id,action:"Booking requested",
        entityType:"booking",entityId:booking._id,summary:`Requested ${room.name} in ${room.building} for ${booking.date}.`}],{session});
      const notifyStart=performance.now();
      const admins=await User.find({role:"admin"}).select("_id").session(session).lean();
      if(admins.length)await require("../models/Notification").insertMany(admins.map(({_id})=>({
        recipient:_id,entityType:"booking",entityId:booking._id,targetPage:"Room bookings",
        dedupeKey:`booking:${booking._id}:requested:${_id}`,title:"New room booking request",
        message:`${room.name} in ${room.building} requested for ${booking.date}, ${booking.startTime}-${booking.endTime}.`
      })),{session});
      return {status:201,booking,room,notifyMs:performance.now()-notifyStart};
    });
    if(result.status!==201)return res.status(result.status).json({message:result.message});
    const {booking,room,notifyMs}=result;
    if(bookingStats.hasSubscribers)bookingStats.publish({waitMs:transactionStart-started,lockMs:locked-transactionStart,
      validationMs:checked-locked,transactionMs:performance.now()-transactionStart,notifyMs,retries:attempts-1});
    const populated={...booking.toObject(),room:room.toObject(),bookedBy:{_id:req.user.id,name:req.user.name}};
    return res.status(201).json({ message: "Booking request submitted for approval.", booking: populated });
  } catch (error) {
    return handleError(res, error, "Booking request failed.");
  }
}

async function getBookings(req, res) {
  try {
    const clauses = [];
    if (req.query.recordId !== undefined) {
      if (!mongoose.isValidObjectId(req.query.recordId)) return res.status(400).json({ message: "Record filter is invalid." });
      clauses.push({ _id: req.query.recordId });
    }
    if (req.query.date) {
      if (!isValidDateString(req.query.date)) return res.status(400).json({ message: "Date filter must use a valid YYYY-MM-DD date." });
      clauses.push({ date: req.query.date });
    }
    if (req.query.dateFrom !== undefined || req.query.dateTo !== undefined) {
      if ((req.query.dateFrom !== undefined && !isValidDateString(req.query.dateFrom)) ||
        (req.query.dateTo !== undefined && !isValidDateString(req.query.dateTo)) ||
        (req.query.dateFrom && req.query.dateTo && req.query.dateFrom > req.query.dateTo)) {
        return res.status(400).json({ message: "Booking date range must use valid YYYY-MM-DD dates in ascending order." });
      }
      const dateFilter = {};
      if (req.query.dateFrom) dateFilter.$gte = req.query.dateFrom;
      if (req.query.dateTo) dateFilter.$lte = req.query.dateTo;
      clauses.push({ date: dateFilter });
    }
    if (req.query.startHour !== undefined) {
      const hour = Number(req.query.startHour);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) return res.status(400).json({ message: "Booking start hour must be between 0 and 23." });
      clauses.push({ startTime: { $regex: `^${String(hour).padStart(2, "0")}:` } });
    }
    if (req.query.status !== undefined) {
      if (!["Pending", "Approved", "Rejected", "Cancelled"].includes(req.query.status)) return res.status(400).json({ message: "Booking status filter is invalid." });
      clauses.push({ status: req.query.status });
    }
    if (req.query.room !== undefined) {
      if (!mongoose.isValidObjectId(req.query.room)) return res.status(400).json({ message: "Room filter is invalid." });
      clauses.push({ room: req.query.room });
    }
    if (req.query.building !== undefined) {
      if (typeof req.query.building !== "string" || req.query.building.trim().length > 80) return res.status(400).json({ message: "Building filter must be 80 characters or fewer." });
      const roomIds = await Room.find({ building: req.query.building.trim() }).distinct("_id");
      clauses.push({ room: { $in: roomIds } });
    }
    if (req.query.roomSearch !== undefined) {
      if (typeof req.query.roomSearch !== "string" || req.query.roomSearch.trim().length > 80) return res.status(400).json({ message: "Room search must be 80 characters or fewer." });
      const value = req.query.roomSearch.trim();
      if (value) {
        const regex = { $regex: escapeRegex(value), $options: "i" };
        const roomIds = await Room.find({ $or: [{ name: regex }, { building: regex }] }).distinct("_id");
        clauses.push({ room: { $in: roomIds } });
      }
    }
    const search = readSearch(req, res);
    if (search === false) return;
    if (search) {
      const regex = { $regex: escapeRegex(search), $options: "i" };
      const searchParts = [{ purpose: regex }, { date: regex }, { status: regex }];
      const lookups = [Room.find({ $or: [{ name: regex }, { building: regex }] }).distinct("_id")];
      if (req.user.role === "admin") lookups.push(req.query.quick==="1"
        ? Booking.distinct("bookedBy").then(ids=>User.distinct("_id",{_id:{$in:ids},name:regex}))
        : User.find({name:regex}).distinct("_id"));
      const [roomIds, userIds = []] = await Promise.all(lookups);
      if (roomIds.length) searchParts.push({ room: { $in: roomIds } });
      if (userIds.length) searchParts.push({ bookedBy: { $in: userIds } });
      clauses.push({ $or: searchParts });
    }
    const filter = req.user.role === "admin"
      ? (clauses.length ? { $and: clauses } : {})
      : { $and: [{ bookedBy: req.user.id }, ...clauses] };
    const pagination = readPagination(req, res);
    if (pagination === false) return;
    const sort = readSort(req, res, ["date", "startTime", "endTime", "createdAt", "status", "purpose"], "date");
    if (sort === false) return;
    const bookings = await executeListQuery({ query: Booking.find(filter)
      .populate("room", "name building floor capacity type facilities equipment maintenanceHold available")
      .populate("bookedBy", "name")
      .sort(sort), Model: Booking, filter, pagination, res });
    return res.json(bookings);
  } catch (error) {
    return handleError(res, error, "Failed to fetch booking requests.");
  }
}

async function decideBooking(req, res) {
  const { id } = req.params;
  const { status } = req.body;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: "Invalid booking ID." });
  if (!["Approved", "Rejected"].includes(status)) return res.status(400).json({ message: "Status must be Approved or Rejected." });

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const booking = await Booking.findById(id).session(session);
      if (!booking) {
        result = { code: 404, message: "Booking request not found." };
        return;
      }
      if (booking.bookedBy.toString() === req.user.id) {
        result = { code: 403, message: "You cannot approve or reject your own booking request." };
        return;
      }
      if (booking.status !== "Pending") {
        result = { code: 409, message: `This request is already ${booking.status.toLowerCase()}.` };
        return;
      }
      const roomUpdate = await Room.updateOne(
        { _id: booking.room },
        { $inc: { scheduleVersion: 1 } },
        { session },
      );
      if (!roomUpdate.matchedCount) {
        result = { code: 404, message: "The requested room no longer exists." };
        return;
      }
      const room = await Room.findById(booking.room).session(session);
      if (!room) {
        result = { code: 404, message: "The requested room no longer exists." };
        return;
      }
      if (status === "Approved") {
        await User.updateOne({_id:booking.bookedBy},{$inc:{referenceVersion:1}},{session});
        const required=booking.requirements;
        if(required&&(required.capacity>room.capacity||required.type!==room.type||required.equipment.some(k=>![...room.facilities,...room.equipment.filter(e=>e.status==="Working").map(e=>e.type)].includes(k)))){
          result={code:409,message:"Room no longer meets reservation requirements."};return;
        }
        const maintenanceBlock = await roomMaintenanceBlock(room, session, booking);
        if (maintenanceBlock) {
          result = { code: 409, message: maintenanceBlock };
          return;
        }
        const conflict = await Booking.findOne(conflictFilter(booking, booking._id)).session(session);
        if (conflict) {
          result = { code: 409, message: "This time overlaps an approved booking for the same room." };
          return;
        }
        const classConflict = await classConflictForBooking({
          roomId: booking.room,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
          session,
        });
        if (classConflict.conflict) {
          result = { code: 409, message: classConflict.invalidSchedule
            ? "A class in this room has invalid schedule data; the booking cannot be approved until it is corrected."
            : "This time overlaps a scheduled class in the room." };
          return;
        }
      }
      booking.status = status;
      await booking.save({ session });
      result = { code: 200, bookingId: booking._id };
    });

    if (result?.code !== 200) return res.status(result?.code || 409).json({ message: result?.message || "Booking decision could not be completed." });
    const updatedBooking = await populatedBooking(result.bookingId);
    await recordActivity({ actor: req.user.id, action: `Booking ${status.toLowerCase()}`, entityType: "booking", entityId: result.bookingId, summary: `${updatedBooking.room?.name || "Room"} booking for ${updatedBooking.date} was ${status.toLowerCase()}.` });
    await createNotifications({ recipients: [updatedBooking.bookedBy?._id], title: `Booking ${status.toLowerCase()}`, message: `Your request for ${updatedBooking.room?.name || "a room"} on ${updatedBooking.date} was ${status.toLowerCase()}.`, entityType: "booking", entityId: updatedBooking._id, targetPage: "Room bookings", eventId: `booking:${updatedBooking._id}:${status.toLowerCase()}` });
    return res.json({ message: `Booking ${status.toLowerCase()} successfully.`, booking: updatedBooking });
  } catch (error) {
    return handleError(res, error, "Failed to update booking decision.");
  } finally {
    await session.endSession();
  }
}

async function cancelBooking(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid booking ID." });
  try {
    const booking = await Booking.findOne({ _id: req.params.id, bookedBy: req.user.id });
    if (!booking) return res.status(404).json({ message: "Booking request not found." });
    if (!["Pending", "Approved"].includes(booking.status)) {
      return res.status(409).json({ message: "Only pending or approved requests can be cancelled." });
    }
    booking.status = "Cancelled";
    await booking.save();
    const room = await Room.findById(booking.room).select("name building").lean();
    await recordActivity({ actor: req.user.id, action: "Booking cancelled", entityType: "booking", entityId: booking._id, summary: `${room?.name || "Room"} booking for ${booking.date} was cancelled.` });
    try {
      const admins = await User.find({ role: "admin" }).select("_id").lean();
      await createNotifications({ recipients: admins.map((admin) => admin._id), title: "Room booking cancelled", message: `${room?.name || "Room"} booking for ${booking.date} was cancelled.`, entityType: "booking", entityId: booking._id, targetPage: "Room bookings", eventId: `booking:${booking._id}:cancelled` });
    } catch (error) { console.error("Booking notification recipients lookup failed:", error.name || "Error"); }
    return res.json({ message: "Booking request cancelled.", booking: await populatedBooking(booking._id) });
  } catch (error) {
    return handleError(res, error, "Failed to cancel booking request.");
  }
}

module.exports = { createBooking, getBookings, decideBooking, cancelBooking };
