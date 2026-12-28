const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Class = require("../models/CampusClass");
const User = require("../models/User");
const Notification = require("../models/Notification");
module.exports = async function scenario(t,dir,users,header,row) {
  process.env.JWT_SECRET=crypto.randomBytes(48).toString("hex");
  const express=require("express");
  const host=express();
  const server=host.listen(0,"127.0.0.1");
  await require("events").once(server,"listening");
  t.after(()=>server.close());
  const origin="http://127.0.0.1:"+server.address().port;
  process.env.CLIENT_URL=origin;
  const app=require("../server");
  host.use((req,res,next)=>req.path.startsWith("/api/")?app(req,res):next());
  const [admin,faculty,student,outsider]=users;
  const tech=await User.create({name:"Workshop",role:"technician",email:"tech@test.edu",password:"fixture"});
  function call(user,path,body,method) {
    const token=require("jsonwebtoken").sign({id:user.id,ver:0},process.env.JWT_SECRET,{expiresIn:"10m"});
    return fetch(origin+"/api/"+path,{method:method||(body?"POST":"GET"),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)})
      .then(async r=>({status:r.status,...await r.json()}));
  }
  const term={year:"2030",semester:1,name:"Winter",start:"2030-01-07",end:"2030-02-01",days:["Monday","Tuesday","Wednesday"],holidays:["2030-01-14"],open:"08:00",close:"18:00"};
  assert.equal((await call(student,"classes/terms",term)).status,403);
  assert.equal((await call(tech,"classes/calendar?date="+term.start)).status,403);
  const created=await call(admin,"classes/terms",term);
  assert.ok(created._id,JSON.stringify(created));
  const inventory=[];
  for (const capacity of [12,26,40]) {
    const payload={name:"Lab "+capacity,building:"Science",floor:2,type:"Laboratory",capacity,facilities:["Internet","Computers"],opens:"08:00",closes:"17:00"};
    const room=await call(admin,"rooms",payload);
    assert.equal(room.status,201,JSON.stringify(room));
    inventory.push(room);
  }
  const board=(d,a,b)=>call(admin,"classes/availability?date="+d+"&startTime="+a+"&endTime="+b);
  const before=await board(term.start,"07:00","08:00");
  assert.equal(before.rooms.filter(r=>r.building==="Science"&&r.status==="Closed").length,3);
  assert.equal((await board(term.start,"08:00","09:00")).rooms.filter(r=>r.building==="Science"&&r.status==="Free").length,3);
  const group={code:"LAB_A",department:"Science",program:"Engineering",emails:[student.email]};
  assert.ok((await call(admin,"classes/terms",{group,term:created._id})).saved);
  const input={term:created._id,csv:header+row.replace(",B,",",Winter,").replace("Monday","Tuesday").replace("Classroom","Laboratory").replace("2@test.edu","#lab_a")};
  const draft=await call(admin,"classes/terms",input);
  assert.ok(draft._id);
  const diff=await call(admin,"classes/terms",{compare:draft._id,csv:input.csv.replace("Tuesday","Wednesday")});
  assert.equal(diff.changes[0].kind,"Moved");
  input.draft=draft._id;
  const advanced=await call(admin,"classes/allocation",{...input,profile:"Balanced"});
  assert.equal(advanced.candidates.length,6);
  assert.ok(advanced.count>=advanced.candidates[0].count);
  const plan=await call(admin,"classes/allocation",input);
  assert.equal(plan.count,1,JSON.stringify(plan));
  assert.equal(await Class.countDocuments({section:"Winter"}),0);
  const publication={...input,confirmation:plan.confirmation};
  assert.equal((await call(admin,"classes/allocation",publication)).published,1);
  assert.equal((await call(admin,"classes/allocation",publication)).status,409);
  const c=await Class.findOne({section:"Winter"});
  assert.equal(c.studyGroup.code,"lab_a");
  assert.equal(c.enrolledStudents[0].toString(),student.id);
  const calendar="classes/calendar?date="+term.start;
  for(const u of [faculty,student,outsider]) {
    const result=await call(u,calendar);
    assert.ok(result.events,JSON.stringify(result));
    assert.equal(result.events.some(e=>e.id===c.id),u!==outsider);
  }
  const week="rooms/"+c.room+"/week?date="+term.start;
  const assigned=await call(student,week);
  assert.equal(assigned.days[1].periods.find(p=>p.status==="Class").subject,"CS / Winter");
  assert.ok(!(await call(tech,week)).days[1].periods.some(p=>p.subject));
  const route="classes/"+c.id+"/occurrences";
  const extra={kind:"extra",date:"2030-01-09",startTime:"09:00",endTime:"13:00",duration:60};
  assert.equal((await call(outsider,route,extra)).status,403);
  assert.equal((await call(student,route,extra)).status,403);
  const tool="classes/intelligence";
  const query={text:"Extra lecture 2030-01-09 between 09:00 and 13:00",classId:c.id};
  assert.equal((await call(student,tool,query)).status,403);
  assert.equal((await call(outsider,tool,query)).status,403);
  assert.equal((await call(admin,tool,{...query,choice:{}})).status,400);
  assert.equal((await call(tech,tool,{text:"My calendar"})).status,403);
  assert.equal((await call(student,tool,{text:"Room pressure"})).status,403);
  assert.ok((await call(admin,tool,{text:"Room pressure"})).items.length);
  const roomQuery=await call(student,tool,{text:"Find a laboratory for 25 students on 2030-01-09 between 9 AM and 10 AM"});
  assert.ok(roomQuery.items.length,JSON.stringify(roomQuery));
  const search=await call(faculty,tool,query);
  assert.ok(search.choices?.length,JSON.stringify(search));
  const choice=search.choices[0];
  const confirm={...extra,choice,version:search.version};
  const race=await Promise.all([call(faculty,route,confirm),call(faculty,route,confirm)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409],JSON.stringify(race));
  assert.equal(await Notification.countDocuments({title:"Extra lecture"}),2);
  const status=async (date,slot)=> {
    const result=await call(tech,"classes/availability?date="+date+"&startTime="+slot.startTime+"&endTime="+slot.endTime);
    return result.rooms.find(r=>r.id===slot.room).status;
  };
  assert.equal(await status(extra.date,choice),"Class");
  const booking={date:extra.date,room:choice.room,startTime:choice.startTime,endTime:choice.endTime,purpose:"Discussion"};
  assert.equal((await call(student,"bookings",booking)).status,409);
  const cancel={date:extra.date,kind:"cancel",version:(await Class.findById(c.id)).__v};
  assert.ok((await call(faculty,route,cancel)).saved);
  assert.equal(await status(extra.date,choice),"Free");
  assert.equal((await call(student,"bookings",booking)).status,201);
  const block={date:"2030-01-08",startTime:"10:00",endTime:"11:00"};
  const endpoint="rooms/"+c.room+"/blocks";
  assert.equal(String(c.room),inventory[1]._id);
  const {impact}=await call(admin,endpoint,block);
  assert.equal(impact.classes[0]._id,c.id);
  assert.ok((await call(admin,endpoint,{...block,confirm:JSON.stringify(impact)})).saved);
  const review="classes/review",rules={date:block.date,notify:true};
  assert.equal((await call(student,review,rules)).status,403);
  for(let i=0;i<2;i++){
    const report=await call(admin,review,rules);
    assert.ok(report.findings?.some(f=>f.key==="class"+c.id),JSON.stringify(report));
  }
  assert.equal(await Notification.countDocuments({recipient:admin.id,title:"Campus review for "+block.date}),1);
  const move={...extra,date:block.date,kind:"move"};
  const immediate=await call(admin,route,move);
  assert.equal(immediate.choices[0].startTime,"10:00");
  assert.equal(immediate.choices[0].disruption.minutes,0);
  assert.equal(immediate.choices[0].disruption.roomChanged,true);
  assert.equal(immediate.choices[0].room,inventory[2]._id);
  assert.equal((await call(admin,"rooms/"+inventory[2]._id,{capacity:20},"PATCH")).status,200);
  const alternatives=await call(admin,route,move);
  const selected=alternatives.choices[0];
  assert.notEqual(selected.startTime,"10:00");
  const earlier=await board(move.date,"10:00","11:00");
  assert.equal(earlier.metrics.maintenance,60);
  assert.ok((await call(admin,route,{...move,choice:selected,version:alternatives.version})).saved);
  assert.equal(await status(move.date,selected),"Class");
  assert.ok((await call(admin,review,rules)).resolved>=1);
  assert.equal(await status(move.date,{room:String(c.room),startTime:"10:00",endTime:"11:00"}),"Maintenance");
  for (const user of [faculty,student]) {
    const e=(await call(user,calendar)).events.find(x=>x.id===c.id&&x.date===move.date);
    assert.equal(e.startTime,selected.startTime);
    assert.equal(e.kind,"move");
    assert.ok(await Notification.exists({recipient:user.id,title:"Lecture rescheduled"}));
    assert.ok(await Notification.exists({recipient:user.id,title:"Room maintenance affects your schedule"}));
  }
  const cancelDate="2030-01-15";
  const original=await board(cancelDate,"10:00","11:00");
  assert.equal(original.metrics.scheduled,60);
  assert.ok((await call(admin,route,{kind:"cancel",date:cancelDate,version:(await Class.findById(c.id)).__v})).saved);
  const after=await board(cancelDate,"10:00","11:00");
  assert.equal(after.metrics.scheduled,0);
  assert.equal(after.rooms.find(r=>r.id===String(c.room)).status,"Free");
  assert.equal((await Class.findById(c.id)).changes.length,3);
  assert.equal((await call(admin,"rooms/"+inventory[2]._id,{archived:true},"PATCH")).status,200);
  assert.equal((await board(cancelDate,"10:00","11:00")).rooms.find(r=>r.id===inventory[2]._id).status,"Closed");
  const absenceRoute="classes/"+c.id+"/absence";
  const absence={date:"2030-01-22",startTime:"09:00",endTime:"12:00"};
  assert.equal((await call(faculty,absenceRoute,absence)).status,403);
  const preview=await call(admin,absenceRoute,absence);
  assert.equal(preview.impact.lectures.length,1);
  assert.ok((await call(admin,absenceRoute,{...absence,confirm:JSON.stringify(preview.impact)})).saved);
  const fixes=await call(admin,route,{...move,date:absence.date});
  assert.equal(fixes.choices[0].startTime,"12:00");
  const report=await call(admin,"classes/calendar?date="+absence.date);
  assert.ok(report.events.some(e=>e.issues.includes("Faculty unavailable")));
  const repair={...move,date:absence.date,startTime:"10:00",endTime:"11:00",lookAhead:7};
  const cross=await call(admin,route,repair);
  assert.equal(cross.choices[0].date,"2030-01-23");
  assert.equal(cross.choices[0].disruption.days,1);
  assert.ok(!cross.choices.some(slot=>slot.date==="2030-01-29"));
  const commit={...repair,choice:cross.choices[0],version:cross.version};
  assert.equal((await call(faculty,route,commit)).status,403);
  assert.equal((await call(admin,route,{...commit,choice:{...commit.choice,date:"2030-01-29"}})).status,409);
  const competing=await Promise.all([call(admin,route,commit),call(admin,route,commit)]);
  assert.deepEqual(competing.map(x=>x.status).sort(),[200,409]);
  assert.equal(await status(absence.date,commit.choice),"Free");
  assert.equal(await status(commit.choice.date,commit.choice),"Class");
  assert.equal(await status("2030-01-29",commit.choice),"Class");
  for(const user of [student,faculty]){
    const events=(await call(user,"classes/calendar?date="+absence.date)).events.filter(e=>e.id===c.id);
    assert.deepEqual(events.map(e=>[e.date,e.kind]),[[absence.date,"cancel"],[commit.choice.date,"move"]]);
  }
  assert.ok((await call(admin,absenceRoute,{cancel:report.absences[0].id})).saved);
  const attendance={campusClass:c.id,student:student.id,date:cancelDate,status:"present"};
  assert.equal((await call(faculty,"attendance",attendance)).status,409);
  const attended={...attendance,date:move.date};
  const firstMark=await call(faculty,"attendance",attended);
  const corrected=await call(faculty,"attendance",{...attended,status:"late"});
  assert.ok(firstMark._id);
  assert.equal(firstMark._id,corrected._id);
  assert.equal((await call(admin,route,{kind:"cancel",date:move.date,version:(await Class.findById(c.id)).__v})).status,409);
  const list=await call(student,"classes?includeStudents=true");
  assert.ok(list[0] && !list[0].enrolledStudents);
  const start=performance.now();
  for(let i=0;i<5;i++)await board(cancelDate,"10:00","11:00");
  console.log("Six-room board mean ms over five local requests",((performance.now()-start)/5).toFixed(2));
  if(!process.env.CAMPUS_BENCH)await t.test("Authenticated invalidation stream never forwards another inbox or payload",async()=>{
    assert.equal((await fetch(origin+"/api/live")).status,401);
    const token=require("jsonwebtoken").sign({id:student.id,ver:0},process.env.JWT_SECRET,{expiresIn:"2m"});
    const ctrl=new AbortController();
    const timeout=setTimeout(()=>ctrl.abort(),8000);
    try{
      const response=await fetch(origin+"/api/live",{headers:{Authorization:"Bearer "+token},signal:ctrl.signal});
      assert.equal(response.status,200);
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let chunk=(await reader.read()).value;
      assert.match(chunk,/connected/);
      for(let i=0;i<2;i++){
        await Notification.create({recipient:outsider.id,title:"Private alert",message:"Hidden message"});
        await require("../models/Room").updateOne({_id:inventory[0]._id},{$inc:{referenceVersion:1}});
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      while(!chunk.includes("data: schedule"))chunk+=(await reader.read()).value;
      assert.ok(!chunk.includes("inbox"));
      await Notification.create({recipient:student.id,title:"Test alert",message:"Own message"});
      while(!chunk.includes("data: inbox"))chunk+=(await reader.read()).value;
      assert.ok(!chunk.includes("message")&&!chunk.includes(student.id));
    }finally{clearTimeout(timeout);ctrl.abort();}
  });
  if (!process.env.CAMPUS_BENCH)await t.test("Buildings, simulation isolation, two meetings and effective publication replacement",()=>require("./productScenario")({call,admin,faculty,student,outsider,term,header,row}));
  if(!process.env.CAMPUS_BENCH){
    const Complaint=require("../models/Complaint");
    await Complaint.create(["Low","Urgent","High"].map((priority,i)=>({priority,submittedBy:student.id,
      title:["Paint","Broken fan","Other assignment"][i],description:"Fixture for ranking",room:inventory[1]._id,
      blocksRoom:false,assignedTo:i===2?null:tech.id})));
    const queue=await call(tech,tool,{text:"Maintenance priority 2030-01-08"});
    assert.equal(queue.items.length,2);
    assert.match(queue.items[0],/Broken fan/);
    assert.ok(!(await call(student,tool,{text:"My timetable 2030-01-08"})).items.some(s=>s.includes("@")));
  }
  if (process.env.CAMPUS_BENCH) await require("./campusBenchmark")(call,admin,created._id,header);
  if (process.env.CAMPUS_BROWSER==="1") await require("./scheduleBrowser")(t,dir,host,origin,[admin,faculty,student,tech]);
};
