import {useState} from "react";
export default function Review({api,navigate}){
  const [date,choose]=useState(()=>new Date(Date.now()+330*60000).toISOString().slice(0,10));
  const [notify,enable]=useState(false);
  const [report,show]=useState(null);
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  async function scan(){
    wait(true);warn("");show(null);
    try{show(await api("/classes/review",{method:"POST",body:JSON.stringify({date,notify})}));}
    catch(e){warn(e.message);}finally{wait(false);}
  }
  return <details className="intel review"><summary>Operations review · conflicts and urgent repairs</summary>
    <p>Check lectures and approved reservations for one date, plus up to 100 currently open high-priority reports.</p>
    <div className="suggest">
      <input aria-label="Review date" disabled={busy} type="date" value={date} onChange={e=>{choose(e.target.value);show(null);}}/>
      <label><input disabled={busy} type="checkbox" checked={notify} onChange={e=>enable(e.target.checked)}/> Send me one inbox alert per selected date if issues exist</label>
      <button disabled={busy||!date} onClick={scan}>{busy?"Checking…":"Run review"}</button>
    </div>
    <div aria-live="polite">{error}{report&&<>
      <b>{report.open} open · {report.resolved} resolved · {report.runs.length} recent checks</b>
      <div className="intel-grid">{report.findings.map(f=><button key={f.key} onClick={()=>navigate(f.page)}>{f.severity} · {f.title} → {f.page}</button>)}</div>
      {report.open>30&&<p>Showing the first 30 findings.</p>}
    </>}</div></details>;
}
