const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  name:{type:String,required:true,trim:true,maxlength:80},
  key:{type:String,unique:true,required:true},
  opens:String, closes:String, access:String, archived:{type:Boolean,default:false},
  floors:[{number:Number,label:String,access:String}],
  revision:{type:Number,default:0}
},{timestamps:true});
module.exports=mongoose.model("Building",schema);
