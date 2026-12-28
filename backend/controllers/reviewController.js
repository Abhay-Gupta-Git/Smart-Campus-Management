const Review=require("../models/OperationsReview");
const {snapshot,conflicts}=require("../services/daySchedule");
const {today}=require("../services/calendar");
const {weekdayForDate,intervalsOverlap}=require("../utils/scheduleAvailability");
const Complaint=require("../models/Complaint");
const Notification=require("../models/Notification");
const {runTransaction}=require("../utils/transactions");
module.exports=async function review(req,res){
  const {date,notify=false}=req.body||{};
  if(typeof date!=="string"||!weekdayForDate(date)||date<today()||typeof notify!=="boolean")
    return res.status(400).json({message:"Choose today or a future date."});
  const owner=req.user.id;
  try{
    const result=await runTransaction(async session=>{
      const data=await snapshot(date,session);
      const issues=new Map();
      const flag=(key,title,page,severity="High")=>issues.set(key,{key,title,page,severity});
      for(const e of data.events){
        const reasons=conflicts(data,e);
        if(reasons.length)flag("class"+e._id,e.courseCode+" "+e.startTime+" / "+reasons.join(", "),"Classes");
      }
      for(const r of data.byRoom.values()){
        for(const b of r.periods.filter(p=>p.status==="Reserved")){
          if(r.periods.some(p=>p!==b&&intervalsOverlap(p.startTime,p.endTime,b.startTime,b.endTime)))
            flag("booking"+b._id,r.building+" "+r.name+" / reservation at "+b.startTime+" overlaps another restriction","Room bookings");
        }
      }
      const tickets=await Complaint.find({priority:{$in:["High","Urgent"]},status:{$ne:"Closed"}})
        .select("title priority").sort({_id:1}).limit(100).session(session).lean();
      for(const t of tickets)flag("complaint"+t._id,t.title,"Complaints",t.priority);
      const doc=await Review.findOne({owner,date}).session(session)||new Review({owner,date});
      const at=new Date();
      for(const f of doc.findings){
        if(f.resolvedAt)continue;
        if(!issues.has(f.key))f.resolvedAt=at;
        else{Object.assign(f,issues.get(f.key));issues.delete(f.key);}
      }
      for(const value of issues.values())doc.findings.push({...value,firstSeen:at});
      const open=doc.findings.filter(f=>!f.resolvedAt);
      doc.runs.push({at,open:open.length,notify});
      doc.runs=doc.runs.slice(-30);
      await doc.save({session});
      if(notify&&open.length){
        const dedupeKey="review:"+owner+":"+date;
        await Notification.updateOne({dedupeKey},{$setOnInsert:{dedupeKey,recipient:owner,createdAt:at,updatedAt:at,
          title:"Campus review for "+date,message:open.length+" findings at first alert. Run the overview review for current details.",
          targetPage:open[0].page}},{upsert:true,session,timestamps:false,setDefaultsOnInsert:true});
      }
      return {open:open.length,findings:open.slice(0,30),resolved:doc.findings.length-open.length,runs:doc.runs};
    });
    res.json(result);
  }catch(error){
    const stale=error.code===11000||error.name==="VersionError";
    res.status(stale?409:503).json({message:stale?"Another review just finished. Refresh.":"Review unavailable. Try again."});
  }
};
