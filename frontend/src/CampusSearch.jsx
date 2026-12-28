import {useEffect,useState} from "react";

export default function CampusSearch({pages,api,endpoints,close,navigate,record}){
  const [query,type]=useState("");
  const [results,show]=useState([]);
  const [busy,wait]=useState(false);
  const [index,focus]=useState(0);
  const text=query.trim();
  const items=[...pages.filter(p=>p.toLowerCase().includes(text.toLowerCase())).map(label=>({label})),...results];
  useEffect(()=>{
    const controller=new AbortController();
    focus(0);show([]);wait(text.length>=2);
    if(text.length<2)return;
    const timer=setTimeout(async()=>{
      const groups=await Promise.all(pages.filter(p=>["Classrooms","Classes","Faculty","Room bookings","Notices","Complaints"].includes(p)).map(async page=>{
        try{
          const {data}=await api(endpoints[page]+"?quick=1&limit=4&page=1&search="+encodeURIComponent(text),{signal:controller.signal,withMeta:true});
          return data.map(r=>({page,id:r._id,label:r.courseCode?[r.courseCode,r.displaySection||r.section,r.courseName].join(" / "):r.purpose?[r.date,r.purpose].join(" / "):r.title||[r.building,r.name].filter(Boolean).join(" / ")}));
        }catch{return [];}
      }));
      if(!controller.signal.aborted){show(groups.flat());wait(false);}
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[text,api,pages,endpoints]);
  function open(item){
    if(!item)return;
    close();
    if(item.id)record({targetPage:item.page,entityId:item.id});else navigate(item.label);
  }
  function keys(e){
    if(e.key==="Enter")open(items[index]);
    if(items.length&&["ArrowDown","ArrowUp"].includes(e.key)){
      e.preventDefault();
      const next=(index+(e.key==="ArrowDown"?1:-1)+items.length)%items.length;
      focus(next);
      document.getElementById("hit-"+next)?.scrollIntoView({block:"nearest"});
    }
  }
  return <div className="command-backdrop" onMouseDown={e=>e.target===e.currentTarget&&close()}>
    <section className="command-dialog" role="dialog" aria-label="Campus search">
      <div className="command-search"><input autoFocus maxLength={100} placeholder="Search campus records and pages" value={query} onKeyDown={keys} onChange={e=>type(e.target.value)}/><button onClick={close}>Esc</button></div>
      <div className="command-results">{items.map((item,i)=><div key={item.id||item.label}>
        {(!i||item.page!==items[i-1].page)&&<p className="command-label">{item.page||"Navigation"}</p>}
        <button style={{width:"100%",outline:index===i?"2px solid var(--brand)":undefined}} id={"hit-"+i} onClick={()=>open(item)}>{item.label}</button>
      </div>)}
      {busy?"Searching…":!items.length?"No matching records":null}</div>
      <footer>↑ ↓ Select · Enter to open</footer>
    </section>
  </div>;
}
