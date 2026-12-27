import {useState} from "react";

export default function Blocks({records,request,refresh}) {
  const [slot,setSlot] = useState({room:"",date:"",startTime:"",endTime:""});
  const [impact,setImpact] = useState(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const room = records.find(r => r._id === slot.room);
  async function submit(cancel) {
    setBusy(true);
    setMessage("");
    setImpact(null);
    try {
      const result = await request(room._id,cancel ? {cancel} : {...slot,confirm:impact ? JSON.stringify(impact) : undefined});
      if (result.saved) {
        setMessage("Maintenance updated. Existing classes and bookings are unchanged.");
        refresh();
      } else setImpact(result.impact);
    } catch(e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  function change(e) {
    setImpact(null);
    setMessage("");
    setSlot({...slot,[e.target.name]:e.target.value});
  }
  return <details className="sch" style={{padding:16}}>
    <summary>Schedule maintenance & review impact</summary>
    <fieldset disabled={busy}>
      <select aria-label="Room" name="room" value={slot.room} onChange={change}>
        <option value="">Choose room on this page</option>
        {records.map(r => <option key={r._id} value={r._id}>{r.building} · {r.name}</option>)}
      </select>
      {["date","startTime","endTime"].map(key => <label key={key}>{key}
        <input name={key} type={key==="date"?"date":"time"} value={slot[key]} onChange={change}/>
      </label>)}
      {impact && <p>{impact.classes.length} weekly classes affected {impact.classes.map(c => c.courseCode+" / "+c.section).join(", ")} · {impact.bookings.length} approved bookings affected {impact.bookings.map(b => b.startTime+"–"+b.endTime).join(", ")}. Move classes from Classes and contact reservation owners separately.</p>}
      <button disabled={!room} onClick={() => submit()}>{impact ? "Confirm maintenance" : "Preview impact"}</button>
      {room?.blocks?.filter(b => !b.cancelledAt).map(b => <p key={b._id}>{b.date} {b.startTime}–{b.endTime} <button onClick={() => submit(b._id)}>Cancel block</button></p>)}
    </fieldset>
    <p role="status">{message}</p>
  </details>;
}
