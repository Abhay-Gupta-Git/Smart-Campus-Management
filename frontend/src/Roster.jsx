import {useState,useEffect} from "react";

export default function Roster({api,role,refresh}){
  const [date,pick]=useState(new Date(Date.now()+330*60000).toISOString().slice(0,10));
  const [id,select]=useState("");
  const [events,list]=useState([]);
  const [data,set]=useState(null);
  const [threshold,target]=useState(75);
  const [message,tell]=useState("");
  const [query,search]=useState("");
  const [revision,bump]=useState(0);
  const [busy,wait]=useState(false);
  const student=role==="student";
  const url="/attendance/"+id+"/roster?date="+date;
  useEffect(()=>{
    const ctrl=new AbortController();
    set(null);
    if(!date&&!student)return;
    api(student?"/attendance/summary":id?url:"/classes/calendar?date="+date,{signal:ctrl.signal})
      .then(r=>{if(ctrl.signal.aborted)return;if(r.events)list(r.events.filter(e=>e.date===date&&e.kind!=="cancel"));else set(r);})
      .catch(e=>{if(!ctrl.signal.aborted)tell(e.message);});
    return ()=>ctrl.abort();
  },[api,student,url,date,id,revision]);
  async function save(){
    wait(true);tell("");
    try{
      const marks=data.students.filter(s=>s.status).map(s=>({student:s._id,status:s.status,updatedAt:s.updatedAt}));
      const result=await api(url,{method:"POST",body:JSON.stringify({marks,version:data.version})});
      tell(result.saved+" marks updated.");bump(i=>i+1);refresh();
    }catch(e){tell(e.message);}finally{wait(false);}
  }
  const rows=data?.students?.filter(s=>(s.name+" "+s.studentId).toLowerCase().includes(query.toLowerCase()))||[];
  const update=(student,status)=>set({...data,students:data.students.map(s=>s._id===student||(!student&&rows.includes(s))?{...s,status}:s)});
  if(student)return <section className="sch"><small>ATTENDANCE BY SUBJECT</small><h2>Plan your attendance</h2>
    <label>Target percentage<input type="number" min="1" max="100" value={threshold} onChange={e=>target(+e.target.value)}/></label>
    <p>Present and late marks count as attended. The estimate assumes you attend every next session.</p>
    <div className="ops-choices">{data?.subjects.map(s=>{
      const n=Math.ceil((threshold*s.total-100*s.attended)/(100-threshold));
      return <article key={s.code}><strong>{s.code} · {s.title}</strong><h2>{(100*s.attended/s.total).toFixed(1)}%</h2>
        <span>{s.attended} of {s.total} attended</span>
        <p>Latest first · {s.recent.join(" / ")}</p>
        <p>{s.remaining} unmarked meetings scheduled over the next 90 days. Attending all would give {((s.attended+s.remaining)*100/(s.total+s.remaining)).toFixed(1)}%.</p>
        {threshold>0&&threshold<100&&n>s.remaining&&<p>Target outside this 90-day window.</p>}
        {threshold<=0||threshold>100?"Enter a target from 1 to 100":100*s.attended>=threshold*s.total?"Target reached":threshold===100?"100% is unreachable with a recorded absence":n+" consecutive sessions needed"}</article>;
    })}</div>{data?.subjects.length===0&&<p>No recorded sessions yet.</p>}<p role="status">{message}</p></section>;
  return <section className="sch"><small>MEETING ROSTER</small><h2>Mark attendance</h2>
    <fieldset disabled={busy}><div className="sch-bar"><label>Lecture date<input type="date" value={date} onChange={e=>{pick(e.target.value);select("");list([]);tell("");}}/></label>
      <select aria-label="Scheduled meeting" value={id} onChange={e=>{select(e.target.value);tell("");search("");}}>
        <option value="">Select a meeting</option>{events.map(e=><option value={e.id} key={e.id}>{e.startTime} · {e.subject} · {e.room}</option>)}</select>
      <button onClick={()=>{bump(i=>i+1);tell("");}}>Reload</button></div>
      {data?.students&&<><div className="sch-bar"><input placeholder="Search roster" value={query} onChange={e=>search(e.target.value)}/>
        <button onClick={()=>update(null,"present")}>Mark visible present ({rows.length})</button></div>
        <div className="roster-list">{rows.map(s=><label key={s._id}>{s.name} · {s.studentId}<select value={s.status||""} onChange={e=>update(s._id,e.target.value)}>
          <option disabled value="">Unmarked</option>{["present","absent","late"].map(v=><option key={v}>{v}</option>)}</select></label>)}</div>
        <button className="sch-action" disabled={!data.students.some(s=>s.status)} onClick={save}>Save all marked students</button></>}
    </fieldset><p role="status">{message}</p></section>;
}
