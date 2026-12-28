import {Simulation} from "./Operations";
import Terms from "./Terms";
import { useState } from "react";

const template = "courseCode,section,faculty,day,startTime,endTime,capacity,type,equipment,room,students\n";

export default function Allocation({request,refresh,records,api,revision}) {
  const [profile,strategy]=useState("Balanced");
  const [term,choose]=useState("");
  const [draft,save]=useState("");
  const [replacement,replace]=useState({});
  const [repair,setRepair] = useState("");
  const [csv,setCsv] = useState(template);
  const [preview,setPreview] = useState(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  function edit(value) {
    replace({});save("");setCsv(value);
    setPreview(null);
    setMessage("");
  }
  async function submit(confirmation) {
    setBusy(true);
    setMessage("");
    setPreview(null);
    try {
      const result = await request(repair ? {repair,confirmation} : {...replacement,profile,csv,confirmation,term:term||undefined,draft:draft||undefined});
      if (result.published) {
        setMessage(repair ? "Classroom changed. Faculty and enrolled students notified." : "Published "+result.published+" classes. Skipped rows were left unchanged.");
        replace({});save("");refresh();
      } else setPreview(result);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <details className="sch" style={{padding:"1rem",border:"1px solid currentColor",borderRadius:12,marginBottom:16}}>
    <summary style={{cursor:"pointer",fontWeight:600}}>Import weekly classes or change a classroom</summary>
    <label>Scheduling action <select disabled={busy} value={repair} onChange={e => {setRepair(e.target.value);edit(csv);}}>
      <option value="">Allocate from CSV</option>
      {records.map(c => <option key={c._id} value={c._id}>Move {c.courseCode} / {c.section} from {c.room?.name}</option>)}
    </select></label>
    {repair ? <p>Find a different room at the same time. Older classes without saved requirements use capacity only for room suitability.</p> : <>
    <Terms draft={draft} replacement={replacement} replace={value=>{replace(value);setPreview(null);}} api={api} term={term} choose={v=>{edit(csv);choose(v);}} csv={csv} revision={revision} disabled={busy}
      restore={d=>{edit(d.csv);choose(d.term);if(d.status==="Draft")save(d._id);setMessage(d.status+" "+d._id.slice(-5)+" loaded");}}/>
    <p>Use existing course codes, new sections, faculty email, full weekday and 24-hour HH:mm times. Separate student emails or equipment with |. Leave room ID blank for automatic assignment. For multiple sessions, add a meeting column with a short unique label such as AM or PM. Plain CSV only, up to 100 rows.</p>
    <a download="weekly.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(template)}>Download template</a>{" "}
    <input aria-label="Import CSV" type="file" accept=".csv" disabled={busy} onChange={async event => {
      const file = event.target.files[0];
      if (!file) return;
      setBusy(true);
      edit("");
      try {
        if (file.size > 80000) throw new Error("Choose a CSV under 80 KB.");
        edit(await file.text());
      } catch (error) { setMessage(error.message); }
      finally { setBusy(false); }
    }}/>
    <textarea aria-label="Weekly CSV" rows={5} style={{width:"100%",marginBlock:12}} disabled={busy} value={csv} onChange={event => edit(event.target.value)}/>
    <Simulation api={api} csv={csv} term={term} revision={revision}/>
    </>}
    {!repair&&<label>Optimize for <select value={profile} disabled={busy} onChange={e=>{strategy(e.target.value);setPreview(null);}}>
      {["Balanced","Capacity","Students","Faculty","Continuity","Baseline"].map(p=><option key={p}>{p}</option>)}</select></label>}
    <button className="primary" disabled={busy} onClick={() => submit()}>Preview allocations</button>
    <p role="status">{busy ? "Processing…" : message}</p>
    {preview && <>
      {preview.candidates&&<div className="intel"><strong>Selected plan / {preview.strategy}</strong>
        <p>Maximize ready lectures first. Compare unused seats, adjacent building changes for students and faculty, and room changes from the replaced version. Lower is better. Ties may produce identical schedules.</p>
        <p>Balanced penalty = spare seats + 5 per student trip + 15 per faculty trip + 30 per changed room.</p>
        <div className="intel-grid">{preview.candidates.map(c=><article key={c.name} style={c.name===preview.strategy?{borderColor:"#27ad95",background:"#27ad9512"}:undefined}><b>{c.name} / {c.count} ready</b>
          <p>{c.waste} spare seats / {c.students} student trips / {c.faculty} faculty trips / {c.moves} moves</p>Balanced penalty {c.penalty}</article>)}</div></div>}
      {preview.before&&<article><strong>Replacing from {replacement.effective} / all prior meetings in this version will end</strong>
        {preview.before.map(c=><p key={c.id}>{c.label} / {c.slot}</p>)}<strong>Proposed schedule</strong></article>}
      <h3>{preview.count} ready · {preview.results.length-preview.count} skipped</h3>
      <p>{preview.elapsedMs} ms to plan. Room eligibility checked before ranking. Only ready rows will publish.</p>
      <ul>{preview.results.map(row => <li key={row.line}>Row {row.line} · {row.label} — {row.error ? "Skipped — "+row.error : [row.location,row.day,row.start+"-"+row.end,row.roomType,row.seats+" of "+row.roomCapacity+" seats required"].join(" / ")}</li>)}</ul>
      <button className="primary" disabled={!preview.count || busy || (preview.before && preview.count!==preview.results.length)} onClick={() => submit(preview.confirmation)}>{repair ? "Confirm room change" : "Confirm & publish "+preview.count+(preview.count===1?" assigned class":" assigned classes")}</button>
    </>}
  </details>;
}
