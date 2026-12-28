const test=require("node:test");
const assert=require("node:assert/strict");
const {parse,interpret}=require("../services/intent");
test("nine optimizer scenarios maintain feasibility",()=>{require("./optimizerBenchmark")();});
test("dated inventory combines independent changes, preserving the earliest state",()=>{
  const {asOf}=require("../services/infrastructure");
  const room={building:"New",floorLabel:"Reading",capacity:70,history:[
    {until:"2030-01-02",building:"Old",floorLabel:"Stacks"},
    {until:"2030-01-04",capacity:40,building:"New"},
    {until:"2030-01-05",equipment:[{type:"Fan",status:"Working"}],maintenanceHold:false}
  ]};
  const old=asOf(room,"2030-01-01");
  assert.deepEqual([old.floorLabel,old.capacity,old.building,old.equipment[0].status],["Stacks",40,"Old","Working"]);
  assert.equal(asOf(room,"2030-01-04").capacity,70);
});
test("campus time, capacity, equipment and validation",()=>{
  const p=parse("Find a classroom for 75 MCA students tomorrow between 10 AM and 12 PM with a projector");
  assert.deepEqual([p.startTime,p.endTime,p.capacity,p.equipment],["10:00","12:00",75,["projector"]]);
  assert.equal(parse("Free rooms 25:00"),null);
  assert.equal(parse("Free rooms second floor right now").floor,2);
  assert.equal(parse("two-hour seminar next Monday").duration,120);
});
test("provider outage or malformed response falls back without authorizing writes",async()=>{
  process.env.CAMPUS_PROVIDER="ollama";
  try{
    for(const f of [async()=>{throw Error()},async()=>Response.json({response:"extra"})]){
      const result=await interpret("query my teaching",f);
      assert.equal(result.parsed,null);
      assert.match(result.provider,/unavailable/);
      assert.equal((await interpret("free rooms",f)).parsed.intent,"rooms");
    }
    assert.equal((await interpret("query my teaching",async()=>Response.json({response:"calendar"}))).parsed.intent,"calendar");
  }finally{delete process.env.CAMPUS_PROVIDER;}
});
