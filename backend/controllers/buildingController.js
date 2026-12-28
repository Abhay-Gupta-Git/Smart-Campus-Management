const Building=require("../models/Building");
const Room=require("../models/Room");
const Log=require("../models/ActivityLog");
const {isValidTime}=require("../utils/scheduleAvailability");
const {runTransaction}=require("../utils/transactions");
const respond=require("../utils/respondError");
const key=name=>name.trim().toLocaleLowerCase();
const valid=(s,n)=>typeof s==="string"&&s.length<=n;
const fail=message=>{throw Object.assign(new Error(message),{locationError:true});};

async function attach(room,session){
  const k=key(room.building);
  let site=await Building.findOne({key:k}).session(session);
  if(!site){
    const floors=await Room.distinct("floor",{building:room.building}).collation({locale:"en",strength:2}).session(session);
    site=new Building({name:room.building,key:k,floors:[...new Set([...floors,room.floor])].map(number=>({number,label:"Floor "+number}))});
  }
  if(site.archived)fail("Building is archived.");
  if(!site.floors.some(f=>f.number===room.floor))fail("Create this floor under Buildings first.");
  site.revision++;
  await site.save({session});
  room.building=site.name;
  room.buildingId=site._id;
  room.floorLabel=site.floors.find(f=>f.number===room.floor)?.label;
  room.buildingOpens=site.opens;
  room.buildingCloses=site.closes;
  await room.save({session});
  return room;
}
async function list(req,res){
  try{
    const sites=await Building.find().sort({name:1}).lean();
    const byName=new Map(sites.map(s=>[s.key,s]));
    const locations=await Room.aggregate([{$group:{_id:{building:"$building",floor:"$floor"},count:{$sum:1}}}]);
    for(const {_id:{building,floor},count} of locations){
      const k=key(building);
      if(!byName.has(k))byName.set(k,{name:building,key:k,floors:[]});
      const site=byName.get(k);
      if(!site.floors.some(f=>f.number===floor))site.floors.push({number:floor,label:"Floor "+floor});
      site.count=(site.count||0)+count;
    }
    return res.json({buildings:[...byName.values()]});
  }catch(e){return respond(res,e,"Buildings","Unable to read campus.");}
}
async function save(req,res){
  const {name,opens="",closes="",access="",archived=false,floors,revision}=req.body||{};
  if(!valid(name,80)||!name.trim()||!valid(access,300)||typeof archived!=="boolean"||
    !((opens===""&&closes==="")||(isValidTime(opens)&&isValidTime(closes)&&opens<closes))||
    !Array.isArray(floors)||floors.length>201||new Set(floors.map(f=>f?.number)).size!==floors.length||
    floors.some(f=>!Number.isInteger(f?.number)||f.number<0||f.number>200||!valid(f.label,80)||!valid(f.access??"",300)))
    return res.status(400).json({message:"Check building name, hours and unique floor numbers (0 to 200)."});
  try{
    const saved=await runTransaction(async session=>{
      const site=req.params.id?await Building.findById(req.params.id).session(session):new Building();
      if(!site||(!site.isNew && site.revision!==revision))fail("Location changed. Reload the building.");
      const labels=new Map(site.floors.map(f=>[f.number,f.label]));
      const previous=site.name||name.trim();
      const linked=await Room.find({building:previous}).select("+history").collation({locale:"en",strength:2}).session(session);
      if(archived&&linked.length)fail("Move all rooms before archiving the building.");
      if(linked.some(r=>!floors.some(f=>f.number===r.floor)))fail("Move rooms off a floor before removing it.");
      if(key(previous)!==key(name)&&await Room.exists({building:name.trim()}).collation({locale:"en",strength:2}).session(session))fail("Building already exists.");
      Object.assign(site,{name:name.trim(),key:key(name),access,opens,closes,archived,
        floors:floors.map(({number,label,access})=>({number,label,access}))});
      site.revision++;
      await site.save({session});
      const until=require("../services/calendar").today();
      const snapshots=linked.filter(r=>!r.history?.some(h=>h.until===until)).map(r=>({
        updateOne:{filter:{_id:r._id},update:{$push:{history:{until,building:r.building,floorLabel:r.floorLabel||labels.get(r.floor)||null,
          buildingOpens:r.buildingOpens||null,buildingCloses:r.buildingCloses||null}}}}
      }));
      if(snapshots.length)await Room.bulkWrite(snapshots,{session});
      if(linked.length)await Room.bulkWrite(linked.map(r=>({updateOne:{filter:{_id:r._id},update:{$set:{
        building:site.name,buildingKey:site.key,buildingId:site._id,buildingOpens:opens,buildingCloses:closes,
        floorLabel:floors.find(f=>f.number===r.floor).label
      }}}})),{session});
      await Log.create([{actor:req.user.id,action:"Building updated",entityType:"building",entityId:site._id,summary:site.name+" / "+floors.length+" floors"}],{session});
      return site;
    });
    return res.json(saved);
  }catch(e){
    if(e.locationError)return res.status(409).json({message:e.message});
    return respond(res,e,"Building","Unable to save building.");
  }
}
module.exports={list,save,attach};
