const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  term:{type:mongoose.Schema.Types.ObjectId,ref:"Term",required:true},
  code:String,program:String,department:String,
  students:[{type:mongoose.Schema.Types.ObjectId,ref:"User"}]
},{timestamps:true});
schema.index({term:1,code:1},{unique:true});
module.exports=mongoose.model("StudyGroup",schema);
