const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {spawn} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const Room = require("../models/Room");
const User = require("../models/User");
const Class = require("../models/CampusClass");
const Booking = require("../models/Booking");
const Notification = require("../models/Notification");
const allocation = require("../controllers/allocationController");
const {decideBooking} = require("../controllers/bookingController");
const {classConflictForBooking} = require("../utils/scheduleAvailability");

test("isolated replica set publication and competing approvals", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"campus-test-"));
  const port = 32000 + Math.floor(Math.random()*10000);
  const host = "127.0.0.1:"+port;
  const uri = "mongodb://"+host+"/test?directConnection=true";
  const server = spawn(process.env.MONGOD || "C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe",
    ["--dbpath",dir,"--port",String(port),"--bind_ip","127.0.0.1","--replSet","campusTest","--logpath",path.join(dir,"log")],
    {windowsHide:true,stdio:"ignore"});
  t.after(async () => {
    await mongoose.disconnect();
    server.kill();
  });
  const client = new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:10000});
  try {
    await client.connect();
    assert.equal(server.exitCode,null);
    const admin = client.db("admin");
    assert.equal((await admin.command({serverStatus:1})).pid,server.pid);
    await admin.command({replSetInitiate:{_id:"campusTest",members:[{_id:0,host}]}});
    for(let i=0;i<60 && !(await admin.command({hello:1})).isWritablePrimary;i++)
      await new Promise(resolve => setTimeout(resolve,200));
  } finally { await client.close(); }
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  const [actor,teacher,student,second] = await User.create(["admin","faculty","student","faculty"].map((role,i) =>
    ({role,name:role,email:i+"@test.edu",password:"fixture"})));
  const rooms = await Room.create([15,30,50].map(capacity => ({building:"East",floor:1,name:String(capacity),capacity,facilities:["Internet"]})));
  await Class.create({courseCode:"CS",courseName:"Computing",section:"A",faculty:teacher.id,room:rooms[0].id,day:"Monday",startTime:"09:00",endTime:"10:00",maxEnrollment:15});
  async function invoke(fn,body,id) {
    const res = {status(code){this.code=code;return this},json(data){return {code:this.code ?? 200,...data}}};
    return fn({body,user:{id:actor.id,role:"admin"},params:{id}},res);
  }
  const header = "courseCode,section,faculty,day,startTime,endTime,capacity,type,equipment,room,students\n";
  const row = "CS,B,1@test.edu,Monday,10:00,11:00,25,Classroom,Internet,,2@test.edu";
  const csv = header+[row,row.replace(",B,",",C,"),row.replace(",B,",",D,").replace("1@","3@"),
    row.replace(",B,",",E,").replace("25","80"),row.replace(",B,",",F,").replace("Internet","Laser"),
    row.replace("10:00","11:00")].join("\n");
  const preview = await invoke(allocation,{csv:csv.replace("CS,B,1@test.edu,Monday,11","CS,G,1@test.edu,Monday,11")});
  assert.equal(preview.count,1,JSON.stringify(preview));
  assert.deepEqual(preview.results.slice(1).map(x => x.error),["Faculty overlap","Student overlap","Insufficient seats","Room type or equipment mismatch","Invalid weekday or time range"]);
  const body = {csv:header+row};
  const first = await invoke(allocation,body);
  assert.match(first.results[0].location,/30/);
  await Room.updateOne({_id:rooms[1].id},{maintenanceHold:true});
  assert.equal((await invoke(allocation,{...body,confirmation:first.confirmation})).code,409);
  const revised = await invoke(allocation,body);
  assert.match(revised.results[0].location,/50/);
  const attempts = await Promise.all([1,2].map(() => invoke(allocation,{...body,confirmation:revised.confirmation})));
  assert.deepEqual(attempts.map(r=>r.code).sort(),[200,409]);
  assert.equal(await Notification.countDocuments(),2);
  const slot = {roomId:rooms[2].id,date:"2030-01-07",startTime:"10:30",endTime:"11:30"};
  assert.equal((await classConflictForBooking(slot)).conflict,true);
  assert.equal((await classConflictForBooking({...slot,startTime:"11:00"})).conflict,false);
  const requests = await Booking.create([teacher,second].map(u => ({room:slot.roomId,date:slot.date,startTime:"11:00",endTime:"12:00",purpose:"Tutorial",bookedBy:u.id})));
  const decisions = await Promise.all(requests.map(b => invoke(decideBooking,{status:"Approved"},b.id)));
  assert.deepEqual(decisions.map(r=>r.code).sort(),[200,409]);
  const scheduled = await Class.findOne({section:"B"});
  const manage = require("../controllers/blockController");
  const block = {date:slot.date,startTime:"10:00",endTime:"11:15"};
  const {impact} = await invoke(manage,block,rooms[2].id);
  assert.equal(impact.classes.length,1);
  assert.equal(impact.bookings.filter(b=>b.status==="Approved").length,1);
  assert.equal(impact.bookings.filter(b=>b.status==="Pending").length,1);
  assert.equal((await invoke(manage,{...block,confirm:JSON.stringify(impact)},rooms[2].id)).saved,true);
  const changed = await Room.findById(rooms[2].id);
  const {blocked} = require("../utils/scheduleAvailability");
  assert.equal(blocked(changed,slot),true);
  assert.equal(blocked(changed,{...slot,startTime:"11:15"}),false);
  await Room.updateOne({_id:rooms[1].id},{maintenanceHold:false});
  const move = {repair:scheduled.id};
  const alternative = await invoke(allocation,move);
  assert.match(alternative.results[0].location,/30/);
  assert.equal((await invoke(allocation,{...move,confirmation:alternative.confirmation})).published,1);
  assert.equal((await classConflictForBooking(slot)).conflict,false);
  assert.equal((await classConflictForBooking({...slot,roomId:rooms[1].id})).conflict,true);
  assert.equal(await Notification.countDocuments({title:"Classroom changed"}),2);
  assert.equal((await invoke(manage,{cancel:changed.blocks[0].id},changed.id)).saved,true);
  assert.equal(blocked(await Room.findById(changed.id),slot),false);
  await t.test("HTTP roles, drafts, term publication, concurrent extras, cancellation and rescheduling",async child=>{
    await require("./calendarScenario")(child,dir,[actor,teacher,student,second],header,row);
  });
});
