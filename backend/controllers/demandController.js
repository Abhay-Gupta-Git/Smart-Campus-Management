const {loadRange,snapshot,metrics}=require("../services/daySchedule");
const {shift,minutes}=require("../services/calendar");
const {weekdayForDate}=require("../utils/scheduleAvailability");
const respond=require("../utils/respondError");
const Attendance=require("../models/Attendance");
const User=require("../models/User");
module.exports=async function demand(req,res){
  const {date}=req.query;
  const length=Number(req.query.days||7);
  if(!weekdayForDate(date)||date>"9999-11-30"||!Number.isInteger(length)||length<1||length>31)
    return res.status(400).json({message:"Select a valid starting date and 1 to 31 days."});
  try{
    const dates=Array.from({length},(_,i)=>shift(date,i));
    const range=await loadRange(dates,null);
    const marks=await Attendance.aggregate([{$match:{date:{$in:dates}}},{$group:{_id:"$date",total:{$sum:1},
      attended:{$sum:{$cond:[{$in:["$status",["present","late"]]},1,0]}}}}]);
    const days=[],work=new Map(),byBuilding=new Map();
    for(const d of dates){
      const data=await snapshot(d,null,range);
      const hourly=Array(24).fill(0);
      for(const room of data.byRoom.values()){
        const totals=byBuilding.get(room.building)||{teaching:0,reserved:0};
        for(const p of room.periods){
          if(!["Class","Reserved"].includes(p.status))continue;
          const start=minutes(p.startTime),end=minutes(p.endTime);
          for(let h=Math.floor(start/60);h<Math.ceil(end/60);h++)
            hourly[h]+=Math.min(end,60*h+60)-Math.max(start,60*h);
          if(p.status==="Class"){
            totals.teaching+=end-start;
            const key=String(p.faculty);
            work.set(key,(work.get(key)||0)+end-start);
          }else totals.reserved+=end-start;
        }
        byBuilding.set(room.building,totals);
      }
      const day=marks.find(m=>m._id===d);
      days.push({date:d,hourly,...metrics(data),attended:day?.attended||0,marks:day?.total||0});
    }
    const faculty=await User.find({_id:{$in:[...work.keys()]}}).select("name").lean();
    const workload=faculty.map(u=>({name:u.name,minutes:work.get(String(u._id))})).sort((a,b)=>b.minutes-a.minutes);
    return res.json({days,workload,buildings:[...byBuilding].map(([name,totals])=>({name,...totals}))});
  }catch(e){return respond(res,e,"Demand","Unable to calculate scheduled demand.");}
};
