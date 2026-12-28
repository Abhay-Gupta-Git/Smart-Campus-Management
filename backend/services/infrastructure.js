const {today}=require("./calendar");
const Room=require("../models/Room");

// Capture the first pre-change state of the day. Callers hold the room write lock.
async function rememberCondition(room,session){
  const until=today();
  const equipment=room.equipment.map(({type,status})=>({type,status}));
  await Room.updateOne({_id:room._id,history:{$not:{$elemMatch:{until,equipment:{$exists:true}}}}},
    {$push:{history:{until,equipment,maintenanceHold:Boolean(room.maintenanceHold)}}},{session});
}
function asOf(item,date){
  const changes=item.history?.filter(h=>date<h.until)||[];
  const state=changes.reduceRight((value,h)=>({...value,...h}),{...item});
  return {...state,conditionRecorded:changes.some(h=>h.equipment!==undefined),historicalFields:changes.length>0};
}
module.exports={rememberCondition,asOf};
