const test = require("node:test");
const assert = require("node:assert/strict");
const {occurrence,shift,teaches,campusNow} = require("../services/calendar");
const {intervalsOverlap} = require("../utils/scheduleAvailability");
const {free,options} = require("../services/daySchedule");
const {validTerm} = require("../controllers/termController");
const term={name:"Spring",year:"2030",semester:2,start:"2030-01-07",end:"2030-01-21",days:["Monday"],holidays:["2030-01-14"],open:"08:00",close:"17:00"};
const c={day:"Monday",term,startTime:"09:00",endTime:"10:00",room:"a",faculty:"x",enrolledStudents:["s"],maxEnrollment:20,_id:"a"};
test("inclusive term boundaries, holidays, invalid dates and teaching hours",()=>{
  assert.ok(validTerm(term));
  assert.ok(!validTerm({...term,end:"2030-02-29"}));
  assert.ok(occurrence(c,term.start));
  assert.ok(occurrence(c,term.end));
  for(const d of [-7,1,7,21]) assert.equal(occurrence(c,shift(term.start,d)),null);
  assert.ok(!teaches(term,term.start,"07:45","08:15"));
  const recess={...term,breakStart:"12:30",breakEnd:"13:15"};
  assert.ok(!teaches(recess,term.start,"12:00","13:00"));
  assert.ok(teaches(recess,term.start,"13:15","14:15"));
});
test("campus clock rolls into the next date at 18:30 UTC",()=>{
  const epoch=Date.now;
  try{
    Date.now=()=>Date.parse("2030-01-31T18:30:00Z");
    assert.equal(campusNow().slice(0,16),"2030-02-01T00:00");
  }finally{Date.now=epoch;}
});
test("exceptions affect one date without mutating recurrence",()=>{
  const changed={...c,changes:[{date:term.start,kind:"move",room:"b",startTime:"11:00",endTime:"12:00"},{date:term.end,kind:"cancel"}]};
  assert.equal(occurrence(changed,term.start).room,"b");
  assert.equal(occurrence(changed,term.end),null);
  assert.equal(occurrence(c,term.start).room,"a");
});
test("nested and adjacent occupied periods merge without phantom gaps",()=>{
  const periods=[["08:00","10:00"],["09:00","09:10"],["10:00","11:00"],["10:45","11:30"]].map(([startTime,endTime])=>({startTime,endTime}));
  assert.deepEqual(free(periods),[["00:00","08:00"],["11:30","24:00"]]);
  assert.ok(intervalsOverlap("09:00","10:00","09:00","10:00"));
  assert.ok(!intervalsOverlap("09:00","10:00","10:00","10:30"));
});
test("alternative search excludes faculty, shared enrollment, equipment and room conflicts",()=>{
  const r={id:"b",capacity:25,equipment:["AC"],periods:[{startTime:"10:00",endTime:"10:30"}]};
  const data={date:term.start,byRoom:new Map([["b",r]]),events:[{...c,_id:"y",faculty:"y"},{...c,_id:"z",enrolledStudents:[],startTime:"08:00",endTime:"09:00"}]};
  const request={startTime:"08:00",endTime:"11:30",duration:60};
  assert.equal(options(data,c,request)[0].startTime,"10:30");
  assert.deepEqual(options(data,c,{...request,equipment:["Projector"]}),[]);
  r.capacity=19;
  assert.deepEqual(options(data,c,request),[]);
});
