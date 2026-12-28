import {ExplorerNav,Substitute} from "./Operations";
import {useState,useEffect} from "react";
import "./schedule.css";

const ist = () => new Date(Date.now()+330*60000).toISOString();
const day = (date,i) => new Date(Date.parse(date+"T00:00Z")+i*86400000).toISOString().slice(0,10);
const clock = n => String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const minutes = t => +t.slice(0,2)*60 + +t.slice(3);
const colors = {Free:"#158764",Class:"#5266cc",Reserved:"#b57212",Maintenance:"#c04d62",Closed:"#73798b"};
function useLive(api,url,revision) {
  const [data,set] = useState({});
  useEffect(()=>{
    let stopped=false,loading=false;
    const controller=new AbortController();
    async function refresh(){
      if (loading || document.hidden || !url) return;
      loading=true;
      try {
        const result=await api(url,{signal:controller.signal});
        if(!stopped) set({...result,url});
      } catch(e){ if(!stopped) set({error:e.message,url}); }
      finally{ loading=false; }
    }
    refresh();
    const timer=setInterval(refresh,30000);
    window.addEventListener("campus-schedule",refresh);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{stopped=true;controller.abort();clearInterval(timer);window.removeEventListener("campus-schedule",refresh);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
  },[url,revision,api]);
  return data.url===url?data:{};
}
function nowSlot(){
  const now=ist();
  const start=Math.min(minutes(now.slice(11,16)),1438);
  return {date:now.slice(0,10),startTime:clock(start),endTime:clock(Math.min(start+60,1439))};
}
function Filter({items,field,filters,set}){
  return <select aria-label={field} value={filters[field]||""} onChange={e=>set({...filters,[field]:e.target.value})}>
    <option value="">All · {field}</option>
    {[...new Set(items.map(r=>r[field]).filter(v=>v!=null))].sort().map(v=><option key={v} value={v}>{v}</option>)}
  </select>;
}
const matches=(r,f)=>Object.entries(f).every(([k,v])=>!v||String(r[k])===v);
function RoomWeek({api,room,date,revision}){
  const {days=[],error}=useLive(api,"/rooms/"+room.id+"/week?date="+date,revision);
  return <details><summary>Seven-day schedule</summary>{error}
    {days.map(d=><section key={d.date}><strong>{d.date}</strong><Timeline room={d}/>
      {d.periods.map((p,i)=><p key={i}>{p.startTime}–{p.endTime} · {p.subject||p.status}</p>)}
      <p>Free · {d.gaps.map(g=>g.join("–")).join(", ")||"No gaps"}</p>
    </section>)}
  </details>;
}
function Timeline({room}){
  return <div className="sch-track">{room.periods.map((p,i)=><span key={i} title={p.status+" "+p.startTime+"–"+p.endTime}
    style={{left:minutes(p.startTime)/14.4+"%",width:(minutes(p.endTime)-minutes(p.startTime))/14.4+"%",background:colors[p.status]}}/>)}</div>;
}
export function Today({api,role,navigate}){
  const [now,tick]=useState(ist);
  useEffect(()=>{const timer=setInterval(()=>tick(ist()),60000);return ()=>clearInterval(timer);},[]);
  const date=now.slice(0,10);
  const time=now.slice(11,16);
  const {rooms=[]}=useLive(api,"/classes/availability?date="+date+"&startTime="+clock(Math.min(1438,minutes(time)))+"&endTime="+clock(Math.min(1439,minutes(time)+1)));
  const {events=[]}=useLive(api,role==="technician"?"":"/classes/calendar?date="+date);
  const active=events.filter(e=>e.kind!=="cancel");
  const next=active.find(e=>e.date>date||e.endTime>time);
  return <section className="sch ops-today">
    <div className="sch-head"><div><small>CAMPUS TODAY · {time} IST</small>
    <h2>{role==="technician"?"Room operations":role==="admin"?"Teaching & rooms":role==="student"?"My classes":"My teaching day"}</h2></div>
    {next&&<span>{next.date===date&&next.startTime<=time?"Now":"Next"} · {next.subject} · {next.date} {next.startTime} · {next.building} {next.room}</span>}</div>
    <div className="sch-bar">
      <button onClick={()=>navigate("Classrooms")}>{rooms.filter(r=>r.status==="Free").length} / {rooms.length} rooms free</button>
      {role!=="technician"&&<button onClick={()=>navigate("Classes")}>{active.filter(e=>e.date===date).length} lectures today</button>}
      {role==="admin"&&<button onClick={()=>navigate("Classes")}>{active.filter(e=>e.issues.length).length} conflicts this week</button>}
      {role==="technician"&&<button onClick={()=>navigate("Complaints")}>Review work orders</button>}
      <button onClick={()=>navigate("Classrooms")}>{rooms.filter(r=>r.periods.some(p=>p.status==="Maintenance")).length} rooms with maintenance today</button>
    </div>
  </section>;
}
function DailyMetrics({rooms}){
  const totals={Class:0,Reserved:0,Maintenance:0};
  let peak=0,at=0;
  const demand=new Int32Array(1441);
  for(const room of rooms){
    for(const key of Object.keys(totals)){
      let end=0;
      for(const p of room.periods.filter(p=>p.status===key)){
        const start=Math.max(end,minutes(p.startTime));
        end=Math.max(end,minutes(p.endTime));
        totals[key]+=end-start;
        if(key!=="Maintenance"){demand[start]++;demand[end]--;}
      }
    }
  }
  let running=0;
  demand.forEach((v,i)=>{running+=v;if(running>peak){peak=running;at=i;}});
  return <p>Selected rooms · full day · {totals.Class} teaching minutes · {totals.Reserved} reserved minutes · {totals.Maintenance} maintenance minutes · {peak?("Peak "+peak+" scheduled activities at "+clock(at)):"No scheduled demand"}</p>;
}
export function Board({api,role,revision,navigate,sites,editRoom}) {
  const [slot,setSlot]=useState(nowSlot);
  const [filters,set]=useState({});
  const [query,search]=useState("");
  const [capacity,cap]=useState("");
  const [equipment,equip]=useState("");
  const [detail,open]=useState("");
  const [compact,toggle]=useState(false);
  const [message,tell]=useState("");
  const [busy,wait]=useState(false);
  const valid=slot.date && slot.startTime && slot.endTime>slot.startTime;
  const {rooms=[],metrics,error}=useLive(api,valid?"/classes/availability?"+new URLSearchParams(slot):"",revision);
  const filtered=rooms.filter(r=>matches(r,filters)&&r.capacity>=+capacity&&
    (r.building+" "+r.name).toLowerCase().includes(query.toLowerCase())&&r.equipment.join(" ").toLowerCase().includes(equipment.toLowerCase()));
  const room=rooms.find(r=>r.id===detail);
  async function request(e){
    e.preventDefault();wait(true);
    try{await api("/bookings",{method:"POST",body:JSON.stringify({...slot,room:room.id,purpose:e.target.elements.purpose.value})});tell("Request submitted for approval.");}
    catch(err){tell(err.message);}finally{wait(false);}
  }
  return <section className="sch ops-board">
    <div className="sch-head"><div><small>ROOMS · INDIA STANDARD TIME</small><h2>Campus Explorer</h2></div>
      <strong>{filtered.filter(r=>r.status==="Free").length} of {filtered.length} free</strong></div>
    <ExplorerNav rooms={rooms} filters={filters} set={set} sites={sites}/>
    <p>Schematic layout / Scheduled use · refreshes every 30 seconds · physical occupancy unknown</p>
    <div className="sch-bar">{Object.keys(slot).map((k,i)=><label key={k}>{["Date","From","Until"][i]}
      <input type={i?"time":"date"} value={slot[k]} onChange={e=>setSlot({...slot,[k]:e.target.value})}/></label>)}
      <button disabled={!slot.date} onClick={()=>setSlot({...slot,date:day(slot.date,-1)})}>Previous day</button>
      <button disabled={!slot.date} onClick={()=>setSlot({...slot,date:day(slot.date,1)})}>Next day</button>
      <button onClick={()=>setSlot(nowSlot())}>Now</button>
      <button onClick={()=>toggle(!compact)}>{compact?"Grid":"Table"}</button></div>
    <input className="sch-range" type="range" aria-label="Start of one-hour interval" min="0" max="1379" step="1" value={slot.startTime?minutes(slot.startTime):0}
      onChange={e=>setSlot({...slot,startTime:clock(+e.target.value),endTime:clock(+e.target.value+60)})}/>
    <div className="sch-scale">{[0,4,8,12,16,20,23].map(h=><button key={h} onClick={()=>setSlot({...slot,startTime:clock(h*60),endTime:clock(Math.min(1439,h*60+60))})}>{clock(h*60)}</button>)}</div>
    <details className="sch-filters" open={typeof window!=="undefined"&&window.innerWidth>760}>
      <summary>Room filters {Object.values(filters).filter(Boolean).length||query||equipment||capacity?"(active)":""}</summary>
      <div className="sch-bar">
      <input placeholder="Find a room" value={query} onChange={e=>search(e.target.value)}/>
      {["building","floor","type","status"].map(k=><Filter key={k} items={rooms} field={k} filters={filters} set={set}/>)}
      <input type="number" min="0" placeholder="Min seats" value={capacity} onChange={e=>cap(e.target.value)}/>
      <input placeholder="Equipment" value={equipment} onChange={e=>equip(e.target.value)}/>
      <button onClick={()=>{set({});search("");cap("");equip("");}}>Clear filters</button>
      </div>
    </details>
    <div className="sch-bar sch-legend">{Object.entries(colors).map(([name,color])=><span key={name}><b style={{color}}>●</b> {name} {rooms.filter(r=>r.status===name).length}</span>)}</div>
    {!valid?<p>Choose an end time after the start.</p>:error?<p role="alert">{error}</p>:!filtered.length?<p>No matching rooms</p>:null}
    {metrics&&<p>All rooms · teaching use {metrics.scheduledPercent??"-"}% of 24 hours · enrolled seat use {metrics.enrollmentPercent==null?"unavailable":metrics.enrollmentPercent+"%"}</p>}
    {role==="admin"&&filtered.length>0&&<DailyMetrics rooms={filtered}/>}
    <div className={compact?"sch-table":"sch-grid"}>{filtered.map(r=><button className="sch-card" key={r.id} style={{"--stripe":colors[r.status]}} onClick={()=>{open(r.id);tell("");}}>
      <strong>{r.name}</strong><b>{r.status}</b><span>{r.building} · F{r.floor}</span><span>{r.type} · {r.capacity} seats</span>
      <span>{r.equipment.join(", ")||"No listed equipment"}</span>
      <Timeline room={r}/><span>{r.next?"Free "+r.next.join("–"):"No matching gap today"}</span>
    </button>)}</div>
    {room && <div className="sch-shade" onClick={()=>open("")}><aside role="dialog" aria-label="Room schedule" onClick={e=>e.stopPropagation()}>
      <button onClick={()=>open("")}>Close</button><h2>{room.building} · {room.name}</h2>
      <p>{slot.date} · Floor {room.floor} · {room.type} · {room.capacity} seats</p>
      <p>{room.equipment.join(" · ")}</p><Timeline room={room}/>
      <h3>Day schedule</h3>{room.periods.map((p,i)=><p key={i}>{p.startTime}–{p.endTime} · {p.status}</p>)}
      <h3>Free intervals</h3>{room.gaps.map(g=><p key={g[0]}>{g.join("–")}</p>)}
      <RoomWeek api={api} room={room} date={slot.date} revision={revision}/>
      <div className="sch-bar">
        {room.next&&room.status!=="Free"&&<button onClick={()=>{
          setSlot({...slot,startTime:room.next[0],endTime:clock(Math.min(1439,minutes(room.next[0])+minutes(slot.endTime)-minutes(slot.startTime)))});
          open("");}}>Use next gap</button>}
        {role==="admin"&&<button onClick={()=>{open("");editRoom(room.id);}}>Edit classroom</button>}
        <button onClick={()=>navigate("Complaints")}>Open issue reporting</button></div>
      {room.status==="Free" && role!=="technician" && <form onSubmit={request}><input name="purpose" required maxLength={500} placeholder="Booking purpose"/>
        <button className="sch-action" disabled={busy||message==="Request submitted for approval."}>Request {slot.startTime}–{slot.endTime}</button></form>}
      <p role="status">{message}</p>
    </aside></div>}
  </section>;
}

export function Calendar({api,role,records,revision,refresh}){
  const [date,pick]=useState(ist().slice(0,10));
  const [single,one]=useState(false);
  const [issues,only]=useState(false);
  const [filters,set]=useState({});
  const [edit,select]=useState(null);
  const [sub,substitute]=useState(null);
  const [drag,dragging]=useState(null);
  const [proposal,show]=useState(null);
  const [message,tell]=useState("");
  const [busy,wait]=useState(false);
  const {events=[],absences=[],error}=useLive(api,date?"/classes/calendar?date="+date:"",revision);
  const visible=events.filter(e=>matches(e,filters)&&(!issues||e.issues.length)&&(!single||e.date===date));
  function begin(id,kind,d,event){
    substitute(null);
    select({id,kind,version:event?.version,date:d,startTime:event?.startTime||"08:00",endTime:"18:00",duration:event?minutes(event.endTime)-minutes(event.startTime):60,building:event?.building||"",equipment:""});
    show(null);tell("");
  }
  async function apply(choice){
    wait(true);tell("");
    try{
      const body={...edit,equipment:edit.equipment.split(",").map(x=>x.trim()).filter(Boolean),choice,version:proposal?.version??edit.version};
      const absence=edit.kind==="absence";
      if(absence && proposal?.impact)body.confirm=JSON.stringify(proposal.impact);
      const result=await api("/classes/"+edit.id+(absence?"/absence":"/occurrences"),{method:"POST",body:JSON.stringify(body)});
      if(result.saved){pick(result.date||edit.date);select(null);show(null);refresh();tell("Schedule updated.");}
      else {show(result);tell(result.message||"");}
    }catch(e){tell(e.message);show(null);}finally{wait(false);}
  }
  return <section className="sch">
    <div className="sch-head"><div><small>PUBLISHED · IST</small><h2>{role==="admin"?"Timetable studio":"My timetable"}</h2></div>
      <strong>{visible.filter(e=>e.kind!=="cancel").length} lectures · {visible.reduce((n,e)=>n+(e.kind==="cancel"?0:minutes(e.endTime)-minutes(e.startTime)),0)} minutes</strong></div>
    <div className="sch-bar"><button disabled={!date} onClick={()=>pick(day(date,single?-1:-7))}>Previous</button>
      <input type="date" aria-label="Calendar start" value={date} onChange={e=>pick(e.target.value)}/>
      <button disabled={!date} onClick={()=>pick(day(date,single?1:7))}>Next</button><button onClick={()=>pick(ist().slice(0,10))}>Today</button>
      <button onClick={()=>one(!single)}>{single?"Week":"Day"}</button>
      <button onClick={()=>only(!issues)}>{issues?"All lectures":"Conflicts ("+events.filter(e=>e.issues.length).length+")"}</button>
    </div>
    <details className="sch-filters" open={typeof window!=="undefined"&&window.innerWidth>760}>
      <summary>Calendar filters {Object.values(filters).some(Boolean)?"(active)":""}</summary>
      <div className="sch-bar">{["term","group","program","subject","faculty","department","building","room"].map(k=><Filter key={k} items={events} field={k} filters={filters} set={set}/>)}
        <button onClick={()=>set({})}>Clear filters</button></div>
    </details>
    {error && <p role="alert">{error}</p>}
    {date && <div className="sch-week">{Array.from({length:single?1:7},(_,i)=>day(date,i)).map(d=><div key={d} className={drag&&drag.date<d?"drop-day":""} onDragOver={e=>{if(drag&&d>drag.date)e.preventDefault();}} onDrop={e=>{
        e.preventDefault();
        if(!drag||role!=="admin"||d<=drag.date)return;
        begin(drag.id,"move",drag.date,drag);
        select(prev=>({...prev,lookAhead:7,destination:d}));
        dragging(null);
      }}>
      <strong>{new Date(d+"T00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short"})}</strong>
      {visible.filter(e=>e.date===d).map(e=><article key={e.id} draggable={role==="admin"&&e.kind!=="cancel"&&e.date>=ist().slice(0,10)}
        onDragStart={ev=>{ev.dataTransfer.setData("text/plain",e.id);dragging(e);}} onDragEnd={()=>dragging(null)} aria-current={e.date===ist().slice(0,10)&&e.startTime<=ist().slice(11,16)&&e.endTime>ist().slice(11,16)&&e.kind!=="cancel"?"time":undefined} className={e.issues.length?"problem":e.kind}>
        <b>{e.startTime}–{e.endTime}</b><strong>{e.subject}</strong>{e.title}<p>{e.faculty}</p>{e.building} · {e.room}{e.historicalFields&&<small>Recorded changes / {e.floorLabel||"Floor "+e.floor} / {e.capacity} seats</small>}
        <p>{e.kind==="substitute"?"Substitute":e.kind==="cancel"?"Cancelled":e.kind==="move"?"Rescheduled":e.kind==="extra"?"Extra lecture":""}</p>
        <strong>{e.issues.join(" · ")}</strong>
        {e.kind!=="cancel" && d>=ist().slice(0,10) && <>
          {role==="admin"&&<button onClick={()=>begin(e.id,"move",d,e)}>Find alternatives</button>}
          {role==="admin"&&<button onClick={()=>{select(null);substitute(e);}}>Substitute</button>}
          {(role==="admin"||role==="faculty"&&e.kind==="extra")&&<button onClick={()=>begin(e.id,"cancel",d,e)}>Cancel</button>}
        </>}
      </article>)}
    </div>)}</div>}
    {role!=="student" && <div className="sch-bar"><select aria-label="Schedule extra lecture" value="" onChange={e=>begin(e.target.value,"extra",date)}>
      <option disabled value="">Extra lecture · choose a class on this page</option>
      {records.map(c=><option key={c._id} value={c._id}>{c.courseCode} / {c.section}</option>)}</select></div>}
    {role==="admin"&&<details><summary>Faculty availability · {absences.length} absences in this week</summary>
      <select aria-label="Faculty absence" value="" onChange={e=>begin(e.target.value,"absence",date)}>
        <option disabled value="">Select a faculty assignment</option>
        {records.map(c=><option key={c._id} value={c._id}>{c.faculty?.name} / {c.courseCode} / {c.section}</option>)}
      </select>
      {absences.map(a=><p key={a.id}>{a.faculty} · {a.date} {a.startTime}–{a.endTime}
        <button disabled={!a.classId||busy} onClick={async()=>{
          wait(true);
          try{await api("/classes/"+a.classId+"/absence",{method:"POST",body:JSON.stringify({cancel:a.id})});refresh();}
          catch(e){tell(e.message);}finally{wait(false);}
        }}>Remove absence</button></p>)}
    </details>}
    {sub&&<Substitute key={sub.id+sub.date} api={api} event={sub} refresh={refresh} close={()=>substitute(null)}/>}
    {edit && <fieldset disabled={busy}><legend>{edit.kind} · {edit.date} · this date only</legend>
      <div className="sch-bar">{edit.kind!=="cancel" && Object.keys(edit).filter(k=>!["id","kind","version","lookAhead","destination"].includes(k)&&(k!=="date"||edit.kind!=="move")&&(edit.kind!=="absence"||["date","startTime","endTime"].includes(k))).map(k=><label key={k}>{({duration:"Minutes",equipment:"Equipment, separated by commas",building:"Preferred building",startTime:"Earliest",endTime:"Latest end"})[k]||k}
        <input type={({duration:"number",date:"date",startTime:"time",endTime:"time"})[k]||"text"} value={edit[k]} onChange={e=>{show(null);select({...edit,[k]:k==="duration"?+e.target.value:e.target.value});}}/></label>)}
        {edit.kind==="move"&&<label>Search dates<select value={edit.lookAhead||0} onChange={e=>{show(null);select({...edit,lookAhead:Number(e.target.value)});}}>
          <option value="0">Original date only</option><option value="7">Include the next seven days</option>
        </select></label>}
        <button className="sch-action" onClick={()=>apply()}>{edit.kind==="cancel"?"Confirm cancellation":edit.kind==="absence"?proposal?.impact?"Confirm absence":"Preview impact":"Find slots"}</button>
        <button onClick={()=>select(null)}>Dismiss</button></div>
      {proposal?.impact&&<p>Review {proposal.impact.lectures.length} affected lectures · {proposal.impact.lectures.map(l=>l.subject+" "+l.start).join(", ")}. Use calendar alternatives to move each affected lecture.</p>}
      {edit.destination&&<p>Proposed destination {edit.destination}. Find slots to validate the move before confirming.</p>}
      {proposal?.choices&&edit.destination&&!proposal.choices.some(c=>c.date===edit.destination)&&<p>No suitable opening on that date. Other available dates are shown below.</p>}
      <div className="ops-choices">{proposal?.choices?.slice().sort((a,b)=>Number(b.date===edit.destination)-Number(a.date===edit.destination)).map(c=><button key={c.date+c.startTime+c.room} onClick={()=>apply(c)}>Confirm {edit.lookAhead?c.date+' ':''}{c.startTime}–{c.endTime} · {c.label} · {c.capacity} seats{c.disruption&&<small> +{c.disruption.days} days / {c.disruption.minutes} min shift / {c.disruption.roomChanged?"new room":"same room"} / {c.disruption.students} students</small>}</button>)}</div>
    </fieldset>}
    <p role="status">{message}</p>
  </section>;
}
