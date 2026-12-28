import {useEffect,useState} from "react";
const days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
export default function Terms({draft,replacement,replace,api,term,choose,csv,restore,revision,disabled}){
  const [data,set]=useState({terms:[],drafts:[]});
  const [comparison,compare]=useState(null);
  useEffect(()=>compare(null),[csv,term]);
  const [error,tell]=useState("");
  const [busy,wait]=useState(false);
  const url="/classes/terms";
  useEffect(()=>{api(url).then(set).catch(e=>tell(e.message));},[api,revision]);
  async function send(body){
    wait(true);tell("");
    try{
      const result=await api(url,{method:"POST",body:JSON.stringify(body)});
      if(body.compare){compare(result.changes);return;}
      if(body.group){tell("Group saved.");}
      else if(body.archiveDraft)restore({csv,term,status:"Archived",_id:body.archiveDraft});
      else if(body.archive)choose("");
      else if(body.load||body.csv)restore(result);
      else choose(result._id);
      set(await api(url));
    }catch(e){tell(e.message);}finally{wait(false);}
  }
  return <fieldset disabled={disabled||busy}>
    <legend>Academic calendar & versions</legend>
    <details><summary>Create a term</summary>
      <form onSubmit={e=>{
        e.preventDefault();
        const values=new FormData(e.currentTarget);
        send({...Object.fromEntries(values),semester:+values.get("semester"),days:values.getAll("days"),
          holidays:values.get("holidays").split(",").map(v=>v.trim()).filter(Boolean)});
      }}>
        <div className="sch-bar">{Object.entries({name:"Term name",year:"Academic year",semester:"Semester",start:"First date",end:"Last date",open:"Opens",close:"Closes",breakStart:"Break starts",breakEnd:"Break ends",holidays:"Holidays · comma-separated YYYY-MM-DD"}).map(([k,label])=>
          <label key={k}>{label}<input name={k} required={k!=="holidays"&&!k.startsWith("break")} type={({start:"date",end:"date",open:"time",close:"time",breakStart:"time",breakEnd:"time",semester:"number"})[k]||"text"}/></label>)}</div>
        <div className="sch-bar">{days.map((d,i)=><label key={d}>{d}<input name="days" value={d} type="checkbox" defaultChecked={i<5}/></label>)}
          <button className="sch-action">Create term</button></div>
      </form>
    </details>
    <div className="sch-bar"><select aria-label="Academic term" value={term} onChange={e=>choose(e.target.value)}>
      <option value="">Legacy weekly · no end date</option>
      {data.terms.map(t=><option key={t._id} value={t._id} disabled={!t.active}>{t.name} · {t.year} · S{t.semester}{!t.active?" (archived)":""}</option>)}
    </select>
    <button disabled={!term} onClick={()=>send({term,csv})}>Save new draft</button>
    <select aria-label="Load version" value="" onChange={e=>send({load:e.target.value})}><option value="" disabled>Load saved version</option>
      {data.drafts.map(d=><option key={d._id} value={d._id}>{d.status} · {new Date(d.createdAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST · {d._id.slice(-5)}</option>)}
    </select>
    {term&&<button onClick={()=>window.confirm("Close this term to new imports? Published classes remain scheduled.")&&send({archive:term})}>Archive term</button>}</div>
    {data.drafts.some(d=>d.status==="Superseded")&&<p>Restore a timetable by loading a superseded version, saving a new draft and replacing the active publication. Choose an effective date and review the changes before confirming.</p>}
    {draft&&<div className="sch-bar"><label>Publication scope<select value={replacement.replace||""} onChange={e=>replace(e.target.value?{replace:e.target.value}:{})}>
      <option value="">Add meetings</option>
      {data.drafts.filter(d=>d.term===term&&d.status==="Published").map(d=><option value={d._id} key={d._id}>Replace {d._id.slice(-5)} / {d.effective||"legacy"}</option>)}
    </select></label>{replacement.replace&&<label>Effective from<input type="date" value={replacement.effective||""} onChange={e=>replace({...replacement,effective:e.target.value})}/></label>}</div>}
    {term&&<details><summary>Student groups and practical sections</summary>
      <form className="sch-bar" onSubmit={e=>{
        e.preventDefault();
        const group=Object.fromEntries(new FormData(e.currentTarget));
        send({term,group:{...group,emails:group.emails.split(",")}});
      }}>
        {["program","department","code"].map(k=><label key={k}>{k}<input name={k} required/></label>)}
        <label>Student emails separated by commas<textarea required name="emails"/></label>
        <button>Create group</button>
      </form>
      {data.groups?.filter(g=>g.term===term).map(g=><p key={g.code}>Use #{g.code} in the students column · {g.program} / {g.department} · {g.size} students</p>)}
    </details>}
    {data.drafts.length>0&&<details><summary>Compare requirements or archive drafts</summary>
      <p>Compare a saved CSV with the current editor. Changes here do not remove published classes.</p>
      {data.drafts.map(d=><div key={d._id} className="sch-bar">
        <span>{d.status} · {d._id.slice(-5)}</span>
        <button onClick={()=>send({compare:d._id,csv})}>Compare</button>
        {d.status==="Draft"&&<button onClick={()=>send({archiveDraft:d._id})}>Archive draft</button>}
      </div>)}
      {comparison&&<p>{comparison.length?comparison.map(x=>[x.kind,x.label,x.fields?.join(", ")].join(" ")).join(" / "):"No changes."}</p>}
    </details>}
    <p role="alert">{error}</p>
  </fieldset>;
}
