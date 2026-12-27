const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  name:String, year:String, semester:Number, start:String, end:String,
  publicationCount:{type:Number,default:0,select:false},breakStart:String,breakEnd:String,days:[String], holidays:[String], open:String, close:String, active:{type:Boolean,default:true}
},{timestamps:true});
schema.index({year:1,semester:1,name:1},{unique:true});
module.exports = mongoose.model("Term",schema);
