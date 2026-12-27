const Group=require("../models/StudyGroup");
const User=require("../models/User");
const Term = require("../models/Term");
const Draft = require("../models/ScheduleDraft");
const {parse} = require("../services/allocation");
const {days,shift,today,teaches,weekday} = require("../services/calendar");
const {weekdayForDate,isValidTime} = require("../utils/scheduleAvailability");
const respond = require("../utils/respondError");
const id = s => typeof s === "string" && /^[a-f0-9]{24}$/.test(s);
function validTerm(t) {
  return [t.name,t.year].every(s => typeof s === "string" && s.trim() && s.length <= 80) &&
    Number.isInteger(t.semester) && t.semester >= 1 && t.semester <= 16 &&
    weekdayForDate(t.start) && weekdayForDate(t.end) && t.start <= t.end && t.end < '9999-12-31' &&
    Date.parse(t.end)-Date.parse(t.start) <= 366*86400000 &&
    isValidTime(t.open) && isValidTime(t.close) && t.open < t.close &&
    Array.isArray(t.days) && t.days.length > 0 && t.days.length <= 7 && t.days.every(d => days.includes(d)) &&
    Array.isArray(t.holidays) && t.holidays.length <= 366 && t.holidays.every(d => weekdayForDate(d) && d >= t.start && d <= t.end);
}
function meets(term,row) {
  for (let d = term.start > today() ? term.start : today(); d <= term.end; d = shift(d,1)) {
    if (weekday(d) === row.day && teaches(term,d,row.startTime,row.endTime)) return true;
  }
  return false;
}
async function manage(req,res) {
  try {
    const owner = req.user.id;
    if (req.method === "GET") {
      const terms = await Term.find().sort({start:-1}).limit(100).lean();
      const drafts = await Draft.find({owner}).select("-csv").sort({createdAt:-1}).limit(50).lean();
      const groups=await Group.find({term:{$in:terms.map(t=>t._id)}}).limit(500).lean();
      return res.json({terms,drafts,groups:groups.map(({term,code,program,department,students})=>({term,code,program,department,size:students.length}))});
    }
    const {name,year,semester,start,end,days,holidays,open,close,breakStart,breakEnd,archive,csv,term,load} = req.body || {};
    const {group,compare,archiveDraft}=req.body||{};
    if(id(archiveDraft)){
      const changed=await Draft.updateOne({_id:archiveDraft,owner,status:"Draft"},{$set:{status:"Archived"}});
      return changed.matchedCount?res.json({archived:true}):res.status(409).json({message:"Only unpublished drafts can be archived."});
    }
    if(id(compare)){
      const previous=await Draft.findOne({_id:compare,owner}).lean();
      const changes=previous && require("../services/versionDiff")(previous.csv,csv);
      return changes?res.json({changes}):res.status(400).json({message:"Choose a saved draft and supply CSV with unique sections."});
    }
    if(group){
      const {program,department,code,emails}=group;
      if(!id(term)||![program,department,code].every(v=>typeof v==="string"&&v.trim()&&v.length<=80)||
        !/^[a-z0-9_-]+$/i.test(code)||!Array.isArray(emails)||!emails.length||emails.length>1000||
        emails.some(v=>typeof v!=="string")||!await Term.exists({_id:term,active:true}))
        return res.status(400).json({message:"Select an active term. Group codes use letters, numbers, underscores or hyphens."});
      const students=await User.find({role:"student",email:{$in:emails.map(v=>v.trim().toLowerCase())}}).distinct("_id");
      if(students.length!==emails.length)return res.status(400).json({message:"Check duplicate or unknown student emails."});
      await Group.create({term,program:program.trim(),department:department.trim(),code:code.toLowerCase(),students});
      return res.status(201).json({saved:true});
    }
    if (id(load)) {
      const draft = await Draft.findOne({_id:load,owner}).lean();
      return draft ? res.json(draft) : res.status(404).json({message:"Draft unavailable."});
    }
    if (id(archive)) {
      await Term.updateOne({_id:archive},{$set:{active:false}});
      return res.json({archived:true});
    }
    if (csv !== undefined) {
      if (!parse(csv) || !id(term) || !await Term.exists({_id:term,active:true})) return res.status(400).json({message:"Select an active term and use the CSV template."});
      return res.status(201).json(await Draft.create({owner,term,csv}));
    }
    const data = {name,year,semester,start,end,days,holidays,open,close};
    if(breakStart||breakEnd){
      if(!isValidTime(breakStart)||!isValidTime(breakEnd)||breakStart>=breakEnd||breakStart<open||breakEnd>close)
        return res.status(400).json({message:"Break must fit within teaching hours."});
      Object.assign(data,{breakStart,breakEnd});
    }
    if (!validTerm(data)) return res.status(400).json({message:"Check term dates, teaching days, semester and hours. Maximum span is 366 days."});
    return res.status(201).json(await Term.create(data));
  } catch(error) { return respond(res,error,"Academic terms","Cannot manage terms."); }
}
module.exports = {manage,validTerm,id,meets};
