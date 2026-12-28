import {useState} from "react";
import {Compass,ArrowUpRight} from "lucide-react";
import "./intelligence.css";

const examples={
  admin:["Room pressure tomorrow 10:00 to 11:00","Maintenance priorities","Free rooms tomorrow","Extra lecture tomorrow"],
  student:["My attendance","My timetable tomorrow","Free rooms today","Classify leaking tap"],
  faculty:["My timetable tomorrow","Extra lecture tomorrow","Free rooms after 2 PM"],
  technician:["Maintenance priorities","Classify broken projector","Free rooms tomorrow"]
};

export default function Intelligence({api,role,refresh}){
  const prompts=examples[role]||["Free rooms tomorrow"];
  const [text,set]=useState(prompts[0]);
  const [answer,show]=useState(null);
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const [selection,select]=useState(null);
  function edit(value){set(value);show(null);warn("");select(null);}
  async function run(question,classId,choice){
    wait(true);warn("");select(null);
    try{
      const p=answer?.parameters;
      const path=choice?"/classes/"+answer.classId+"/occurrences":"/classes/intelligence";
      const body=choice?{kind:"extra",date:p.date,startTime:p.startTime,endTime:p.endTime,duration:p.duration,
        equipment:p.equipment,choice,version:answer.version}:{text:question,classId};
      const data=await api(path,{method:"POST",body:JSON.stringify(body)});
      if(data.saved){show({title:"Extra lecture scheduled",items:[data.date+" · Calendars updated"]});refresh();}
      else if(classId)show({...data,classId,parameters:p,course:answer.classes.find(c=>c.id===classId)?.label,
        title:data.message||"Select a feasible time",provider:answer.provider});
      else show(data);
    }catch(e){warn(e.message);show(null);}finally{wait(false);}
  }
  const p=answer?.parameters;
  return <section className="intel copilot" aria-label="Campus Copilot">
    <div className="intel-heading"><Compass size={19}/> Campus Copilot <small>Live campus records</small></div>
    <form onSubmit={e=>{e.preventDefault();run(text);}}>
      <input aria-label="Campus question" maxLength={300} required value={text} disabled={busy} onChange={e=>edit(e.target.value)}/>
      <button disabled={busy}>{busy?"Checking…":"Ask"} <ArrowUpRight size={16}/></button>
    </form>
    <div className="suggest">{prompts.map(q=><button disabled={busy} key={q} onClick={()=>{edit(q);run(q);}}>{q}</button>)}</div>
    {error&&<p role="alert">{error}</p>}
    <div aria-live="polite">{answer&&<div className="answer">
      <strong>{answer.title}</strong>
      {answer.course&&<p>{answer.course} · {p.duration} minutes · No changes until confirmation</p>}
      {p?.intent==="maintenance"&&<p>Priority contributes up to 60 points, age up to 14, upcoming lectures up to 30 and equipment issues 5.</p>}
      {p?.intent==="pressure"&&<p>Available for the whole interval. Try another time if no rooms fit.</p>}
      <p>{answer.provider} {p&& !["attendance","classify"].includes(p.intent)&&" · "+p.date}
        {["rooms","pressure","extra"].includes(p?.intent)&&" · "+p.startTime+"–"+(p.flexible?"18:00":p.endTime)}
        {p?.capacity>0&&" · "+p.capacity+" seats minimum"}</p>
      {answer.items?.length===0&&!answer.classes?.length&&<p>No matching records. Try a different request.</p>}
      <div className="intel-grid">
        {answer.items?.map((item,i)=><article key={i}>{item}</article>)}
        {answer.classes?.map(c=><button disabled={busy} key={c.id} onClick={()=>run(text,c.id)}>{c.label}</button>)}
        {answer.choices?.map(c=><button disabled={busy} aria-pressed={selection===c} key={c.room+c.startTime} onClick={()=>select(c)}>{c.label} · {c.startTime}–{c.endTime}</button>)}
      </div>
      {selection&&<button disabled={busy} onClick={()=>run(text,null,selection)}>Confirm extra lecture · {answer.course} · {selection.label} · {p.date} · {selection.startTime}–{selection.endTime}</button>}
    </div>}</div>
  </section>;
}
