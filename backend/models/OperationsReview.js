const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  owner:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true},
  date:{type:String,required:true},
  findings:[{_id:false,key:String,title:String,severity:String,page:String,firstSeen:Date,resolvedAt:Date}],
  runs:[{_id:false,at:Date,open:Number,notify:Boolean}]
},{timestamps:true,optimisticConcurrency:true});
schema.index({owner:1,date:1},{unique:true});
module.exports=mongoose.model("OperationsReview",schema);
