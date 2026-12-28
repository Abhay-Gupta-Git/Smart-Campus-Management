const {interpret}=require("../services/intent");
const {today,shift,minutes,clock}=require("../services/calendar");
const {board,snapshot,loadRange}=require("../services/daySchedule");
const Complaint=require("../models/Complaint");
const Class=require("../models/CampusClass");
const {change}=require("./calendarController");
const roles={extra:["faculty","admin"],maintenance:["technician","admin"],attendance:["student"],
  pressure:["admin"],calendar:["admin","faculty","student"],classify:["admin","technician","faculty","student"],rooms:["admin","faculty","student","technician"]};
const pending=new Set();
function category(text){
  return /internet|wifi|network/i.test(text)?"Network":/light|fan|power|socket/i.test(text)?"Electrical":
    /projector|screen/i.test(text)?"AV":/water|leak/i.test(text)?"Plumbing":"General";
}
async function ask(req,res){
  const {text,classId}=req.body||{};
  if(typeof text!=="string"||!text.trim()||text.length>300||Object.keys(req.body).some(k=>!["text","classId"].includes(k))
    ||(classId!==undefined&&(typeof classId!=="string"||!/^[a-f0-9]{24}$/.test(classId))))return res.status(400).json({message:"Enter a short campus question."});
  const {id,role}=req.user;
  if(pending.has(id)||pending.size>=24)return res.status(429).json({message:"Please wait for the current request."});
  pending.add(id);
  try{
    const {parsed:p,provider}=await interpret(text);
    if(!p)return res.status(400).json({message:"Try a room, timetable or attendance question. Use YYYY-MM-DD and 24-hour times."});
    const {intent,date,startTime,endTime,duration,equipment}=p;
    if(!roles[intent]?.includes(role))return res.status(403).json({message:"This tool is unavailable for your role."});
    const send=(title,items,extra={})=>res.json({title,items,provider,parameters:p,...extra});
    if(intent==="classify"){
      const type=category(text);
      const desk={Network:"IT support",Electrical:"Electrical maintenance",AV:"Classroom technology",Plumbing:"Facilities plumbing",General:"Facilities triage"}[type];
      return send("Suggested category",[type+" / "+desk,"Keyword match only. Review before filing. No ticket submitted."]);
    }
    if(intent==="extra"){
      const filter=role==="faculty"?{faculty:id}:{};
      if(!classId){
        const matches=await Class.find({...filter,supersededBy:null,$or:[{"term.end":{$gte:date}},{term:null}]})
          .select("courseCode section displaySection").sort({courseCode:1,_id:1}).limit(50).lean();
        return send("Choose a class to preview",[],{classes:matches.map(c=>({id:c._id,label:c.courseCode+" / "+(c.displaySection||c.section)}))});
      }
      // Preview only. The original endpoint checks ownership again on the explicit commit.
      req.params.id=classId;
      req.body={kind:"extra",date,startTime,endTime,duration,equipment};
      return await change(req,res);
    }
    if(intent==="attendance"){
      const records=await require("../models/Attendance").find({student:id}).select("campusClass status").populate("campusClass","courseCode").lean();
      const groups=new Map();
      for(const r of records){
        const name=r.campusClass?.courseCode||"Archived";
        const g=groups.get(name)||{n:0,a:0};g.n++;if(["present","late"].includes(r.status))g.a++;groups.set(name,g);
      }
      return send("Recorded attendance / 75% planning target",[...groups].map(([k,{a,n}])=>
        k+" / "+a+" of "+n+" ("+Math.round(100*a/n)+"%) / "+Math.max(0,3*n-4*a)+" consecutive attendances needed"));
    }
    if(intent==="maintenance"){
      const tickets=await Complaint.find({status:{$ne:"Closed"},...(role==="technician"?{assignedTo:id}:{})})
        .select("title priority room equipment createdAt").sort({createdAt:1}).limit(200).lean();
      const days=Array.from({length:7},(_,i)=>shift(date,i));
      const range=await loadRange(days,null);
      const counts=new Map();
      for(const d of days)for(const e of (await snapshot(d,null,range)).events){
        const key=String(e.room);counts.set(key,(counts.get(key)||0)+1);
      }
      const ranked=tickets.map(t=>{
        const age=Math.max(0,Math.floor((Date.now()-t.createdAt)/86400000));
        const lectures=counts.get(String(t.room))||0;
        const score=({Urgent:60,High:40,Normal:20,Low:0}[t.priority]||0)+Math.min(age,14)+Math.min(lectures*3,30)+(t.equipment?5:0);
        return {score,label:score+" pts / "+t.title+" / "+t.priority+" / "+age+" days / "+lectures+" upcoming lectures"};
      }).sort((a,b)=>b.score-a.score);
      return send("Maintenance priority / seven days",ranked.slice(0,10).map(x=>x.label));
    }
    const data=await snapshot(date,null);
    if(intent==="calendar")return send("Teaching schedule / "+date,data.events.filter(e=>role==="admin"||
      (role==="faculty"?String(e.faculty)===id:e.enrolledStudents.some(s=>String(s)===id)))
      .sort((a,b)=>a.startTime.localeCompare(b.startTime)).slice(0,30).map(e=>e.startTime+" - "+e.endTime+" / "+e.courseCode+" / "+(data.byRoom.get(String(e.room))?.name||"Unassigned")));
    const rooms=board(data,{startTime,endTime});
    if(intent==="pressure"){
      const groups=new Map();
      for(const r of rooms){
        const g=groups.get(r.type)||{n:0,free:0,seats:0};g.n++;
        if(r.status==="Free"){g.free++;g.seats+=r.capacity;}groups.set(r.type,g);
      }
      return send("Room pressure / scheduled inventory",[...groups].map(([type,g])=>type+" / "+g.free+" of "+g.n+" free / "+g.seats+" available seats"+(!g.free?" / Try another interval":"")));
    }
    const found=[];
    for(const r of rooms){
      if(r.capacity<p.capacity||p.type&&r.type!==p.type||p.floor!==undefined&&r.floor!==p.floor||
        p.building&&r.building.toLowerCase()!==p.building||equipment.some(e=>!r.equipment.some(x=>x.toLowerCase()===e)))continue;
      const gap=p.flexible?r.gaps.find(([a,b])=>Math.min(minutes(b),1080)-Math.max(minutes(a),minutes(startTime))>=duration):null;
      if(p.flexible?!gap:r.status!=="Free")continue;
      const at=gap?Math.max(minutes(gap[0]),minutes(startTime)):minutes(startTime);
      found.push({seats:r.capacity,label:r.building+" / "+r.name+" / "+r.capacity+" seats / "+clock(at)+" - "+(gap?clock(at+duration):endTime)});
    }
    return send(found.length+" suitable rooms / smallest first",found.sort((a,b)=>a.seats-b.seats).slice(0,10).map(x=>x.label));
  }catch{return res.status(503).json({message:"Campus data unavailable. Retry shortly."});}
  finally{pending.delete(id);}
}
module.exports=ask;
