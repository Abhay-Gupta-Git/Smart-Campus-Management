const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  faculty:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true},
  date:String,startTime:String,endTime:String,cancelledAt:Date
},{timestamps:true});
schema.index({faculty:1,date:1,startTime:1});
schema.index({date:1,cancelledAt:1});
module.exports=mongoose.model("FacultyBlock",schema);
