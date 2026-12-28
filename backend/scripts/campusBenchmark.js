const mongoose=require("mongoose");
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const {shift}=require("../services/calendar");
const {performance}=require("node:perf_hooks");
const Class=require("../models/CampusClass");
const Booking=require("../models/Booking");
const Room=require("../models/Room");
const User=require("../models/User");
const Attendance=require("../models/Attendance");
const Group=require("../models/StudyGroup");

// Only invoked from the synthetic scenario after verifying the spawned MongoDB process.
module.exports=async function benchmark(call,admin,term,header){
  const array=(n,make)=>Array.from({length:n},(_,i)=>make(i));
  const oid=()=>new mongoose.Types.ObjectId();
  const buildings=array(10,i=>"Institute "+i);
  const rooms=array(120,i=>({_id:oid(),name:"R"+i,building:buildings[Math.floor(i/12)],floor:Math.floor(i/3)%4,
    capacity:30+i%4*10,type:i%5?"Classroom":"Laboratory",facilities:["Internet"],equipment:[],available:true,
    blocks:i%6?[]:[{date:"2030-02-04",startTime:"15:00",endTime:"16:00"}]}));
  const people=array(6300,i=>({_id:oid(),role:i<300?"faculty":"student",name:"Fixture "+i,email:"fixture"+i+"@test.edu",password:"disabled",referenceVersion:0}));
  const groups=array(240,i=>({_id:oid(),term,program:"Engineering",department:"Applied science",code:"cohort"+i,students:people.slice(300+i*25,325+i*25).map(p=>p._id)}));
  const days=["Monday","Tuesday","Wednesday","Thursday","Friday"];
  const classes=array(2400,i=>{
    const n=i%240,day=days[Math.floor(i/480)],startTime=String(8+Math.floor((i%480)/120)*2).padStart(2,"0")+":00";
    return {_id:oid(),courseCode:"S"+Math.floor(i/240),courseName:"Module "+Math.floor(i/240),section:"G"+n,
      faculty:people[n]._id,room:rooms[i%120]._id,enrolledStudents:groups[n].students,maxEnrollment:25,changes:[],day,startTime,
      endTime:String(+startTime.slice(0,2)+1).padStart(2,"0")+":00",__v:0};
  });
  const bookings=array(600,i=>({room:rooms[i%120]._id,bookedBy:people[i%300]._id,date:shift("2030-02-04",Math.floor(i/120)),startTime:"16:00",endTime:"17:00",status:"Approved",purpose:"Workshop"}));
  const history=classes.flatMap((c,i)=>c.enrolledStudents.map(student=>({campusClass:c._id,student,date:shift("2030-01-07",Math.floor(i/480)),status:"present",markedBy:c.faculty})));
  for(const [model,docs] of [[User,people],[Room,rooms],[Group,groups],[Class,classes],[Booking,bookings],[Attendance,history]])
    await model.collection.insertMany(docs);
  const csv=header+array(20,i=>"S0,New"+i+",fixture"+(240+i)+"@test.edu,Monday,09:00,10:00,25,Classroom,Internet,,").join("\n");
  const timings={};
  async function measure(label,fn){
    const samples=[];
    for(let i=0;i<11;i++){
      const start=performance.now();
      const results=await fn(i);
      if(i)samples.push(performance.now()-start);
      for(const r of [].concat(results)) assert.ok([200,201].includes(r.status),label+" "+r.status+" "+r.message);
    }
    samples.sort((a,b)=>a-b);
    timings[label]={medianMs:+((samples[4]+samples[5])/2).toFixed(2),p95Ms:+samples[9].toFixed(2),p99Ms:+samples[9].toFixed(2),batchesPerSecond:+(10000/samples.reduce((a,b)=>a+b)).toFixed(2),errors:0};
  }
  const date="2030-02-04";
  const slot={date,startTime:"08:00",endTime:"13:00",duration:60};
  const route="classes/"+classes[0]._id+"/occurrences";
  await measure("availability",()=>call(admin,"classes/availability?date="+date+"&startTime=08:00&endTime=09:00"));
  await measure("adminWeek",()=>call(admin,"classes/calendar?date="+date));
  await measure("dashboard",()=>call(admin,"dashboard"));
  await measure("globalSearch",()=>Promise.all(["rooms","classes","faculty","bookings","notices","complaints"].map(p=>call(admin,p+"?quick=1&search=Fixture&limit=4&page=1"))));
  await measure("allocation20",()=>call(admin,"classes/allocation",{csv}));
  await measure("extraOptions",()=>call(admin,route,{...slot,date:"2030-02-05",kind:"extra"}));
  await measure("repair",()=>call(admin,route,{...slot,kind:"move",lookAhead:7}));
  const telemetry=[];
  const channel=require("node:diagnostics_channel").channel("campus.booking");
  const collect=x=>telemetry.push(x);
  channel.subscribe(collect);
  await measure("twoParallelBookingRequests",i=>Promise.all(array(2,j=>call(admin,"bookings",{room:String(rooms[i*4+j]._id),date,startTime:"17:00",endTime:"18:00",purpose:"Lab visit"}))));
  channel.unsubscribe(collect);
  const bookingMeans=Object.fromEntries(Object.keys(telemetry[0]||{}).map(k=>[k,+(telemetry.reduce((n,b)=>n+b[k],0)/telemetry.length).toFixed(2)]));
  const explain=await Class.find({courseName:/Fixture/i}).limit(4).explain("executionStats");
  const {totalDocsExamined,totalKeysExamined,nReturned}=explain.executionStats;
  await measure("copilotPressure",()=>call(admin,"classes/intelligence",{text:"Room pressure 2030-02-04 08:00 to 09:00"}));
  await measure("balanced20",()=>call(admin,"classes/allocation",{csv,profile:"Balanced"}));
  const report={bookingMeans,courseNameProbe:{totalDocsExamined,totalKeysExamined,nReturned},environment:{node:process.version,platform:process.platform,mongo:(await mongoose.connection.db.admin().command({buildInfo:1})).version},syntheticAdded:{buildings:10,floors:40,rooms:120,faculty:300,students:6000,groups:240,weeklyMeetings:2400,attendance:60000,bookings:600,blocks:20},samples:10,timings};
  console.log(JSON.stringify(report));
  fs.writeFileSync(path.resolve(__dirname,"../../docs/benchmark-"+(["m3before","m3after","m3final","m3tuned","m3atomic","baseline"].includes(process.env.CAMPUS_BENCH)?process.env.CAMPUS_BENCH:"current")+".json"),JSON.stringify(report,null,2));
};
