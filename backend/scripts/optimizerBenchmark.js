// Pure in-memory workloads, deterministic row and room identifiers.
const {optimize}=require("../services/optimizer");
const {allocate}=require("../services/allocation");
const assert=require("node:assert/strict");
const scenarios=["small","dense","too large","equipment","faculty","group","maintenance","impossible","university"];
const array=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
function workload(name){
  const n=name==="university"?100:name==="dense"?24:4;
  const users=array(n,i=>({_id:"f"+i,email:"f"+i,role:"faculty"}));
  users.push({_id:"s",email:"student",role:"student"});
  const rooms=array(n,i=>({_id:"r"+i,name:"R"+i,building:i?"West":"East",capacity:i?32:30,
    available:name!=="impossible",equipment:[],facilities:[],type:"Classroom"}));
  const rows=array(n,i=>({line:i+2,courseCode:"X",section:String(i),faculty:"f"+(name==="faculty"?0:i),
    students:name==="group"||i===0?["student"]:[],day:"Monday",startTime:"10:00",endTime:"11:00",
    capacity:name==="too large"?100:30,equipment:name==="equipment"?["projector"]:[]}));
  const classes=[{courseCode:"X",section:"prior",faculty:"f0",room:"r1",enrolledStudents:["s"],
    day:"Monday",startTime:"09:00",endTime:"10:00",changes:[]}];
  return {rows,context:{users,rooms,classes,bookings:[],holds:new Set(name==="maintenance"?["r0"]:[])}};
}
function check(results,context){
  const rooms=new Set(),people=new Set();
  for(const {entry:e} of results)if(e){
    const r=context.rooms.find(x=>x._id===e.room);
    assert.ok(r.available&&r.capacity>=e.maxEnrollment&&!context.holds.has(e.room));
    assert.ok(e.requiredEquipment.every(x=>r.facilities.includes(x)));
    assert.ok(!rooms.has(e.room));rooms.add(e.room);
    for(const id of [e.faculty,...e.enrolledStudents]){
      assert.ok(!people.has(id));people.add(id);
    }
  }
}
function run(){
  return scenarios.map(name=>{
    const {rows,context}=workload(name);
    const t=performance.now();
    const base=allocate(rows,context);
    const split=performance.now();
    const advanced=optimize(rows,context,null,"Balanced");
    const end=performance.now();
    check(base,context);check(advanced.results,context);
    const baseline=advanced.candidates[0],chosen=advanced.candidates.find(c=>c.name===advanced.strategy);
    assert.equal(baseline.count,base.filter(x=>x.entry).length);
    assert.ok(chosen.count>=baseline.count);
    assert.equal(chosen.count,({faculty:1,group:1,maintenance:3,impossible:0,equipment:0,"too large":0})[name]??rows.length);
    if(name==="small")assert.ok(chosen.penalty<baseline.penalty);
    return {name,rows:rows.length,baseline,chosen,violations:0,baselineMs:+(split-t).toFixed(3),portfolioMs:+(end-split).toFixed(3)};
  });
}
if(require.main===module){
  const results=run();
  require("node:fs").writeFileSync(require("node:path").join(__dirname,"../../docs/optimizer-results.json"),JSON.stringify(results,null,2));
  console.table(results.map(r=>({name:r.name,allocated:r.chosen.count,base:r.baseline.penalty,balanced:r.chosen.penalty,ms:r.portfolioMs})));
}
module.exports=run;
