const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Room",
      required: true,
    },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    requirements:mongoose.Schema.Types.Mixed,
    previousSlots:[{room:{type:mongoose.Schema.Types.ObjectId,ref:"Room"},date:String,startTime:String,endTime:String,changedAt:Date}],
    purpose: { type: String, required: true },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Cancelled"],
      default: "Pending",
      index: true,
    },
    bookedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

bookingSchema.index({ room: 1, date: 1, status: 1, startTime: 1, endTime: 1 });
bookingSchema.index({ bookedBy: 1, date: 1, startTime: 1 });
bookingSchema.index({ date: 1, status: 1 });
bookingSchema.index({ date: 1, startTime: 1 });

module.exports = mongoose.model("Booking", bookingSchema);
