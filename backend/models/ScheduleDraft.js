const mongoose = require("mongoose");
module.exports = mongoose.model("ScheduleDraft",new mongoose.Schema({
  owner:{type:mongoose.Schema.Types.ObjectId,ref:"User",index:true},
  term:{type:mongoose.Schema.Types.ObjectId,ref:"Term"},
  csv:String, status:{type:String,default:"Draft"}, publishedAt:Date
},{timestamps:true}));
