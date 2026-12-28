const {today,campusNow,days,weekday,shift,clock,minutes}=require("./calendar");
const {weekdayForDate}=require("../utils/scheduleAvailability");
const intents=["rooms","calendar","attendance","maintenance","pressure","extra","classify"];
function parse(text){
  const q=text.trim().toLowerCase();
  const intent=/^classify\b/.test(q)?"classify":/\bextra (lecture|class)\b/.test(q)?"extra":
    /attendance/.test(q)?"attendance":/maintenance|priority|repairs/.test(q)?"maintenance":
    /shortage|pressure|bottleneck/.test(q)?"pressure":/\b(schedule|classes|timetable|lectures|calendar)\b/.test(q)?"calendar":
    /room|lab|seminar/.test(q)?"rooms":null;
  if(!intent)return null;
  let date=q.match(/\b\d{4}-\d\d-\d\d\b/)?.[0]||shift(today(),q.includes("tomorrow")?1:0);
  const day=days.find(d=>q.includes(d.toLowerCase()));
  if(day&&!/\b\d{4}-\d\d-\d\d\b/.test(q))date=shift(today(),(days.indexOf(day)-days.indexOf(weekday(today()))+7)%7||7);
  if(!weekdayForDate(date)||date>"9999-12-24")return null;
  const times=[...q.matchAll(/\b(\d{1,2})(?::(\d\d)\s*(am|pm)?|\s*(am|pm))\b/g)].map(([,hh,mm,a,b])=>{
    const h=Number(hh),m=Number(mm||0),suffix=a||b;
    if(m>59||h>23||(suffix&&(h<1||h>12)))return NaN;
    return (suffix?h%12+(suffix==="pm"?12:0):h)*60+m;
  });
  const number=q.match(/\b(two|one|\d+)[ -]?(hour|minute)/);
  const duration=number?({two:2,one:1}[number[1]]||Number(number[1]))*(number[2]==="hour"?60:1):60;
  const start=times[0]??(q.includes("right now")?minutes(campusNow().slice(11,16)):540);
  const end=times[1]??(intent==="extra"||q.includes("after")?1080:start+duration);
  if(!(start<end&&end<1440&&duration>=5&&duration<=480)||times.length>2)return null;
  const floor=q.match(/\b(first|second|third|ground|\d+)(?:st|nd|rd|th)? floor/)?.[1];
  return {intent,date,startTime:clock(start),endTime:clock(end),duration,
    flexible:q.includes("after")||(!times.length&&!q.includes("right now")&&!!number),
    capacity:Number(q.match(/\b(\d+)\s+(?:\w+\s+)?(?:students|people|seats)\b/)?.[1]||0),
    floor:floor===undefined?undefined:({first:1,second:2,third:3,ground:0}[floor]??Number(floor)),
    building:q.match(/\bbuilding\s+([\w-]+)/)?.[1],
    type:q.includes("lab")?"Laboratory":q.includes("classroom")?"Classroom":"",
    equipment:["projector","internet","computers","ac"].filter(e=>new RegExp("\\b"+e+"\\b").test(q)||e==="computers"&&q.includes("computer lab"))};
}
// A local provider can only suggest a read intent for otherwise unrecognized input.
async function interpret(text,request=fetch){
  const parsed=parse(text);
  if(process.env.CAMPUS_PROVIDER!=="ollama"||parsed)return {parsed,provider:"Local rules"};
  try{
    const response=await request("http://127.0.0.1:11434/api/generate",{method:"POST",signal:AbortSignal.timeout(1800),
      headers:{"Content-Type":"application/json"},body:JSON.stringify({model:process.env.CAMPUS_MODEL||"llama3.2",
        stream:false,options:{num_predict:8,temperature:0},prompt:"Return one label only: rooms, calendar, attendance, maintenance, pressure. Query "+JSON.stringify(text)})});
    if(!response.ok)throw Error();
    const reader=response.body.getReader();
    let size=0,parts=[];
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>16384){await reader.cancel();throw Error();}
      parts.push(value);
    }
    const label=JSON.parse(Buffer.concat(parts).toString("utf8")).response.trim();
    if(!intents.slice(0,5).includes(label))throw Error();
    return {parsed:parsed||parse(label+" "+text),provider:parsed?"Local rules":"Ollama suggestion"};
  }catch{return {parsed,provider:"Local rules (provider unavailable)"};}
}
module.exports={interpret,parse};
