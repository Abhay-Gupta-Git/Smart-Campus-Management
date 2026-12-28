const {allocate}=require("./allocation");
const profiles=["Baseline","Capacity","Students","Faculty","Continuity","Balanced"];
function optimize(rows,context,source,profile){
  const rooms=new Map(context.rooms.map(r=>[String(r._id),r.building]));
  const prior=new Map((source?.classes||[]).map(c=>[c.courseCode+"/"+(c.displaySection||c.section),String(c.room)]));
  const history=context.classes.filter(c=>!c.supersededBy);
  // Only score immediate adjacent lessons on a shared teaching day.
  const adjacent=new Map();
  function cost(e,room){
    const key=[e.courseCode,e.section].join("/");
    if(!adjacent.has(key)){
      const peers=history.filter(c=>c.day===e.day&&(c.endTime===e.startTime||c.startTime===e.endTime)
        &&(!c.term||!e.term||(c.term.end>=e.term.start&&e.term.end>=c.term.start)));
      const ids=new Set(e.enrolledStudents);
      adjacent.set(key,peers.map(c=>({building:rooms.get(String(c.room)),faculty:+(String(c.faculty)===e.faculty),
        students:c.enrolledStudents.filter(id=>ids.has(String(id))).length})));
    }
    let students=0,faculty=0;
    for(const peer of adjacent.get(key))if(peer.building!==room.building){
      students+=peer.students;faculty+=peer.faculty;
    }
    return {students,faculty,waste:room.capacity-e.maxEnrollment,moves:+(prior.has(key)&&prior.get(key)!==String(room._id))};
  }
  const score=({students,faculty,waste,moves})=>waste+students*5+faculty*15+moves*30;
  const inventory=new Map(context.rooms.map(r=>[String(r._id),r]));
  const plans=profiles.map((name,index)=>{
    const results=allocate(rows,context,index? (e,r)=>{
      const c=cost(e,r);
      return [0,c.waste,c.students,c.faculty,c.moves,score(c)][index];
    }:null,index);
    const totals={students:0,faculty:0,waste:0,moves:0};
    let count=0;
    for(const {entry} of results)if(entry){
      count++;
      const c=cost(entry,inventory.get(entry.room));
      for(const k in totals)totals[k]+=c[k];
    }
    return {results,name,count,...totals,penalty:score(totals)};
  });
  const field={Capacity:"waste",Students:"students",Faculty:"faculty",Continuity:"moves",Balanced:"penalty"};
  const chosen=profile==="Baseline"?plans[0]:[...plans].sort((a,b)=>b.count-a.count||a[field[profile]]-b[field[profile]]||a.penalty-b.penalty)[0];
  return {results:chosen.results,strategy:chosen.name,candidates:plans.map(({results,...rest})=>rest)};
}
module.exports={profiles,optimize};
