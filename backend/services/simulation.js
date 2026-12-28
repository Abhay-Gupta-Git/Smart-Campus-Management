const {isValidTime}=require("../utils/scheduleAvailability");
function simulate(rows,inventory,change){
  const rooms=inventory.map(r=>({...r}));
  const {action,room,capacity,opens,closes}=change;
  const target=rooms.find(r=>String(r._id)===room);
  if(action==="growth"&&target&&Number.isInteger(capacity)&&capacity>0&&capacity<=10000){
    rows=rows.map(r=>({...r,capacity:Math.max(capacity,+r.capacity)}));
    rooms.push({...target,_id:"simulation",name:target.name+" (new)",capacity,blocks:[]});
  }
  else if(action==="building"&&target)rooms.filter(r=>r.building===target.building).forEach(r=>{r.available=false;});
  else if(action==="floor"&&target)rooms.filter(r=>r.building===target.building&&r.floor===target.floor).forEach(r=>{r.available=false;});
  else if(action==="disable"&&target)target.available=false;
  else if(action==="hours"&&target&&isValidTime(opens)&&isValidTime(closes)&&opens<closes)Object.assign(target,{opens,closes});
  else if(Number.isInteger(capacity)&&capacity>0&&capacity<=10000){
    if(action==="size")rows=rows.map(r=>({...r,capacity:Math.max(capacity,+r.capacity)}));
    else if(action==="capacity"&&target)target.capacity=capacity;
    else if(action==="clone"&&target)rooms.push({...target,_id:"simulation",name:target.name+" (proposed)",blocks:[],capacity});
    else return null;
  }else return null;
  return {rows,rooms};
}
module.exports=simulate;
