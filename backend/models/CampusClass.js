const mongoose = require("mongoose");

const campusClassSchema = new mongoose.Schema(
  {
    courseName: { type: String, required: true, trim: true },
    courseCode: { type: String, required: true, trim: true, uppercase: true },
    section: { type: String, required: true, trim: true },
    department: { type: String, trim: true, maxlength: 120, default: null },
    faculty: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Room",
      required: true ,
    },
    day: {
      type: String,
      required: true,
      enum: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
    },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    maxEnrollment: { type: Number, default: 60, min: 1 },
    publication:{type:mongoose.Schema.Types.ObjectId,ref:"ScheduleDraft",index:true},
    supersededBy:{type:mongoose.Schema.Types.ObjectId,ref:"ScheduleDraft"},
    displaySection:String,
    roomHistory:[{until:String,room:{type:mongoose.Schema.Types.ObjectId,ref:"Room"}}],
    studyGroup:{code:String,program:String,department:String},
    term: mongoose.Schema.Types.Mixed,
    changes: [{date:String,faculty:{type:mongoose.Schema.Types.ObjectId,ref:"User"},requirements:[String],kind:{type:String,enum:["cancel","move","extra","substitute"]},room:{type:mongoose.Schema.Types.ObjectId,ref:"Room"},startTime:String,endTime:String}],
    requiredType: String,
    requiredEquipment: [String],
    enrolledStudents: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    referenceVersion: { type: Number, default: 0, select: false },
  },
  { timestamps: true },
);

campusClassSchema.index({ courseCode: 1, section: 1 }, { unique: true });
campusClassSchema.index({ faculty: 1, day: 1, startTime: 1 });
campusClassSchema.index({ enrolledStudents: 1, day: 1, startTime: 1 });
campusClassSchema.index({ day: 1, room: 1, startTime: 1, endTime: 1 });
campusClassSchema.index({ room: 1 });

campusClassSchema.index({"changes.date":1,"changes.room":1});
module.exports = mongoose.model("CampusClass", campusClassSchema);
