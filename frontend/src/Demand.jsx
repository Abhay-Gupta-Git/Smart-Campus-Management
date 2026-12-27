import {useState,useEffect} from "react";

export default function Demand({api}){
  const [date,pick]=useState(new Date(Date.now()+330*60000).toISOString().slice(0,10));
  const [days,windowSize]=useState(7);
  const [report,show]=useState(null);
  const [error,tell]=useState("");
  useEffect(()=>{
    show(null);tell("");
    if(!date)return;
    const controller=new AbortController();
    api("/classes/demand?date="+date+"&days="+days,{signal:controller.signal}).then(show)
      .catch(e=>{if(!controller.signal.aborted)tell(e.message);});
    return ()=>controller.abort();
  },[api,date,days]);
  const peak=Math.max(1,...(report?.days.flatMap(d=>d.hourly)||[]));
  const total=key=>report.days.reduce((sum,d)=>sum+d[key],0);
  const columns=["date","scheduled","reserved","maintenance","marks","attended","enrollmentPercent"];
  const csv=report?[columns.join(","),...report.days.map(d=>columns.map(k=>d[k]).join(","))].join("\r\n"):"";
  return <section className="sch"><small>SPACE PLANNING · IST</small><h2>Hourly demand</h2>
    <div className="sch-bar"><label>Starting date<input type="date" value={date} onChange={e=>pick(e.target.value)}/></label>
      <select aria-label="Days in report" value={days} onChange={e=>windowSize(e.target.value)}>{[1,7,14,31].map(n=><option key={n} value={n}>{n} days</option>)}</select>
      {report&&<a download={"campus-demand-"+date+".csv"} href={"data:text/csv;charset=utf-8,"+encodeURIComponent(csv)}>Export daily CSV</a>}</div>
    {error?<p role="alert">{error}</p>:!report?<p>{date?"Calculating demand…":"Select a date"}</p>:<>
      <div className="ops-choices">{[["scheduled","Lecture minutes"],["reserved","Reservation minutes"],["maintenance","Maintenance minutes"],["attended","Present or late"]].map(([key,label])=><article key={key}>
        <strong>{label}</strong><h2>{total(key).toLocaleString()}{key==="attended"?" / "+total("marks"):""}</h2></article>)}</div>
      <p>Scheduled room-minutes per hour, including approved reservations. Darker cells indicate higher demand within this date range.</p>
      <div className="demand-grid" tabIndex={0}><table><thead><tr><th>Day</th>{report.days[0].hourly.map((_,h)=><th key={h}>{String(h).padStart(2,"0")}</th>)}</tr></thead>
        <tbody>{report.days.map(d=><tr key={d.date}><th>{d.date}</th>{d.hourly.map((n,h)=><td key={h} title={d.date+" / "+h+":00 / "+n+" scheduled minutes"}
          style={{background:"color-mix(in srgb, #126658 "+Math.round(100*n/peak)+"%, var(--canvas))",color:n/peak>.55?"white":"var(--ink)"}}>{n||"·"}</td>)}</tr>)}</tbody></table></div>
      <div className="ops-split"><details><summary>Building demand</summary>{report.buildings.map(b=><p key={b.name}>{b.name} · {b.teaching} teaching / {b.reserved} reserved minutes</p>)}</details>
        <details><summary>Teaching workload</summary>{report.workload.map((f,i)=><p key={i}>{f.name} · {f.minutes} minutes</p>)}{!report.workload.length&&<p>No scheduled teaching.</p>}</details></div>
    </>}
  </section>;
}
