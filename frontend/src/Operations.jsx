import {useEffect,useState} from "react";
import {Building2,ArrowRight,MapPin,Plus,FlaskConical} from "lucide-react";

const blank=()=>({name:"",opens:"",closes:"",access:"",floors:[],archived:false});
export function Buildings({api,refresh,sites}){
  const [model,set]=useState(blank);
  const [busy,wait]=useState(false);
  const [message,tell]=useState("");
  const patch=values=>set({...model,...values});
  async function save(e){
    e.preventDefault();wait(true);tell("");
    try{
      const next=await api("/rooms/buildings"+(model._id?"/"+model._id:""),{method:model._id?"PATCH":"POST",body:JSON.stringify(model)});
      set(next);tell("Building saved.");refresh();
    }catch(err){tell(err.message);}finally{wait(false);}
  }
  return <details className="sch campus-buildings"><summary><Building2 size={17}/> Buildings & floors · {sites.length}</summary>
    <div className="ops-split"><div className="ops-stack">
      <button onClick={()=>{set(blank());tell("");}}><Plus size={15}/> New building</button>
      {sites.map(site=><button key={site.key} aria-pressed={model.name===site.name} onClick={()=>{set({...blank(),...site});tell("");}}>
        <strong>{site.name}</strong> · {site.floors.length} floors · {site.count||0} rooms {site.archived?"(archived)":""}</button>)}
    </div>
    <form onSubmit={save}><fieldset disabled={busy}><legend>{model._id?"Edit building":"Register location"}</legend>
      <div className="sch-bar">{["name","opens","closes","access"].map(k=><label key={k}>{({name:"Building",opens:"Opens",closes:"Closes",access:"Accessibility"})[k]}
        <input value={model[k]||""} required={k==="name"} type={["opens","closes"].includes(k)?"time":"text"} onChange={e=>patch({[k]:e.target.value})}/></label>)}</div>
      {model.floors.map((f,i)=><div className="sch-bar" key={i}>{["number","label","access"].map(k=><label key={k}>{k==="access"?"Accessibility":k==="number"?"Floor":"Label"}
        <input type={k==="number"?"number":"text"} min={0} max={200} required={k!=="access"} value={f[k]??""} onChange={e=>patch({floors:model.floors.map((item,j)=>i===j?{...item,[k]:k==="number"?+e.target.value:e.target.value}:item)})}/></label>)}
        <button type="button" onClick={()=>patch({floors:model.floors.filter((_,j)=>j!==i)})}>Remove floor</button></div>)}
      <div className="sch-bar"><button type="button" onClick={()=>{const n=Math.max(-1,...model.floors.map(f=>f.number))+1;patch({floors:[...model.floors,{number:n,label:"Floor "+n}]});}}>Add floor</button>
        <label>Archive unused building<input type="checkbox" checked={model.archived} onChange={e=>patch({archived:e.target.checked})}/></label>
        <button className="sch-action">Save building</button></div>
      <p role="status">{message}</p></fieldset></form>
    </div>
  </details>;
}

export function ReservationRepair({api,records,refresh}){
  const [id,choose]=useState("");
  const [result,set]=useState(null);
  const [message,tell]=useState("");
  const [busy,wait]=useState(false);
  async function run(choice){
    wait(true);tell("");
    try{
      const data=await api("/bookings/"+id+"/repair",{method:"POST",body:JSON.stringify({choice,version:result?.version})});
      if(data.saved){tell("Updated reservation and notified the organizer.");set(null);choose("");refresh();}
      else {set(data);if(!data.choices.length)tell("No suitable room within four hours. Review the request with the organizer.");}
    }catch(e){set(null);tell(e.message);}finally{wait(false);}
  }
  return <section className="sch"><small>RESERVATION REPAIR</small><h2>Find another room or time</h2>
    <div className="sch-bar"><select disabled={busy} aria-label="Reservation to move" value={id} onChange={e=>{choose(e.target.value);set(null);tell("");}}>
      <option value="">Select a reservation on this page</option>{records.filter(b=>["Pending","Approved"].includes(b.status)).map(b=>
        <option key={b._id} value={b._id}>{b.date} · {b.startTime} · {b.room?.name} · {b.purpose} / {b.status}</option>)}</select>
      <button disabled={!id||busy} onClick={()=>run()}>Compare alternatives</button></div>
    {result&&<><p>Keep {result.required.type} · {result.required.capacity} seats · {result.required.equipment.join(", ")}</p>
      <div className="ops-choices">{result.choices.map(c=><button disabled={busy} key={c.room+c.startTime} onClick={()=>run(c)}>
        <strong>{c.label}</strong> {c.startTime}–{c.endTime} <span>Confirm move →</span></button>)}</div></>}
    <p role="status">{message}</p></section>;
}

export function Substitute({api,event,refresh,close}){
  const [data,set]=useState(null);
  const [busy,wait]=useState(false);
  const [error,tell]=useState("");
  async function run(faculty){
    wait(true);
    try{
      const result=await api("/classes/"+event.id+"/substitute",{method:"POST",body:JSON.stringify({date:event.date,faculty,version:data?.version})});
      if(result.saved){refresh();close();}else set(result);
    }catch(e){tell(e.message);}finally{wait(false);}
  }
  useEffect(()=>{run();},[]);
  return <fieldset disabled={busy}><legend>Substitute · {event.subject} · {event.date} · {event.startTime}</legend>
    <p>Current teacher · {event.faculty}. Candidates teach this subject in the same department and have no recorded conflict.</p>
    {data&&!data.choices.length&&<p>No eligible teacher. Use Find alternatives to move this lecture.</p>}
    {data?.choices.map(c=><button key={c.id} onClick={()=>run(c)}>Confirm {c.name} · {c.minutes} minutes already scheduled</button>)}
    <button onClick={close}>Dismiss</button><p role="alert">{error}</p></fieldset>;
}

export function Simulation({api,csv,term,revision}){
  const [rooms,list]=useState([]);
  const [scenario,set]=useState({action:"disable",capacity:50,opens:"09:00",closes:"17:00",room:""});
  const [report,show]=useState(null);
  const [busy,wait]=useState(false);
  const [error,tell]=useState("");
  useEffect(()=>{show(null);},[csv,term,revision]);
  async function load(e){
    if(!e.currentTarget.open)return;
    try{list((await api("/classes/availability?date="+new Date().toISOString().slice(0,10)+"&startTime=09:00&endTime=10:00")).rooms);}
    catch(err){tell(err.message);}
  }
  async function run(){
    wait(true);tell("");show(null);
    try{show(await api("/classes/allocation",{method:"POST",body:JSON.stringify({term:term||undefined,csv,scenario})}));}
    catch(err){tell(err.message);}finally{wait(false);}
  }
  function patch(change){show(null);set({...scenario,...change});}
  return <details onToggle={load}><summary><FlaskConical size={16}/> What-if lab · hypothetical only</summary>
    <p>Compare the CSV above against a modified inventory. Neither result is published.</p>
    <fieldset disabled={busy}><div className="sch-bar">
      <select aria-label="Change to simulate" value={scenario.action} onChange={e=>patch({action:e.target.value})}>
        <option value="disable">Close a room</option><option value="building">Close its building</option>
        <option value="floor">Close its floor</option><option value="growth">Raise group size and add a matching room</option><option value="clone">Add a similar room</option><option value="capacity">Change seats</option>
        <option value="size">Raise minimum group size</option><option value="hours">Change hours</option></select>
      {scenario.action!=="size"&&<select aria-label="Simulated room" value={scenario.room} onChange={e=>patch({room:e.target.value})}>
        <option value="">Select room</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.building} · {r.name} · {r.capacity}</option>)}</select>}
      {["size","capacity","clone","growth"].includes(scenario.action)&&<label>Seats<input type="number" min="1" max="10000" value={scenario.capacity} onChange={e=>patch({capacity:+e.target.value})}/></label>}
      {scenario.action==="hours"&&["opens","closes"].map(k=><label key={k}>{k}<input type="time" value={scenario[k]} onChange={e=>patch({[k]:e.target.value})}/></label>)}
      <button onClick={run}>Run simulation</button></div></fieldset>
    {report&&<div className="ops-choices">{["baseline","shortage","proposed"].filter(k=>report[k]).map(k=><article key={k}><strong>{k==="baseline"?"Current inventory":k==="shortage"?"Higher enrollment":"Hypothetical inventory"}</strong>
      <h2>{report[k].assigned} assigned · {report[k].unallocated} unresolved</h2>
      <p>Requested seat use {report[k].seatUse==null?"—":report[k].seatUse+"%"}</p>
      {report[k].failures.map(f=><p key={f.line}>Row {f.line} · {f.reason}</p>)}</article>)}</div>}
    <p role="alert">{error}</p></details>;
}

export function ExplorerNav({rooms,filters,set,sites}){
  const names=[...new Set([...sites.filter(s=>!s.archived).map(s=>s.name),...rooms.map(r=>r.building)])];
  const current=sites.find(s=>s.name===filters.building);
  const local=rooms.filter(r=>r.building===filters.building);
  const floors=[...new Set([...(current?.floors||[]).map(f=>f.number),...local.map(r=>r.floor)])].sort((a,b)=>a-b);
  return <div className="explorer-nav"><div className="ops-strip">
    <button aria-pressed={!filters.building} onClick={()=>set({...filters,building:"",floor:""})}><Building2 size={16}/> All campus</button>
    {names.map(name=>{
      const items=rooms.filter(r=>r.building===name);
      const free=items.filter(r=>r.status==="Free").length;
      const teaching=items.reduce((sum,r)=>sum+r.periods.filter(p=>p.status==="Class").reduce((n,p)=>n+(Date.parse("2000-01-01T"+p.endTime+"Z")-Date.parse("2000-01-01T"+p.startTime+"Z"))/60000,0),0);
      return <button key={name} aria-pressed={filters.building===name} onClick={()=>set({...filters,building:name,floor:""})}>
        <strong>{name}</strong><span>{free}/{items.length} free · {teaching} teaching min</span></button>;
    })}
  </div>
  {filters.building&&<div className="sch-bar"><MapPin size={16}/>{current?.access}
    {floors.map(n=><button key={n} aria-pressed={filters.floor===String(n)} onClick={()=>set({...filters,floor:filters.floor===String(n)?"":String(n)})}>
      {current?.floors.find(f=>f.number===n)?.label||"Floor "+n} {current?.floors.find(f=>f.number===n)?.access}</button>)}</div>}
  </div>;
}
