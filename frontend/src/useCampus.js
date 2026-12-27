import {useEffect} from "react";

export function useCampus(api,token){
  useEffect(()=>{
    if(!token)return;
    const ctrl=new AbortController();
    let reconnect,started=false;
    const timers=new Map();
    function invalidate(topic){
      clearTimeout(timers.get(topic));
      timers.set(topic,setTimeout(()=>window.dispatchEvent(new Event("campus-"+topic)),250));
    }
    async function listen(){
      try{
        const response=await fetch(api+"/live",{headers:{Authorization:"Bearer "+token},signal:ctrl.signal});
        if(!response.ok||!response.headers.get("content-type")?.includes("event-stream"))return;
        const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest="";
        while(!ctrl.signal.aborted){
          const {value,done}=await reader.read();
          if(done)break;
          const frames=(rest+value).split("\n\n");rest=frames.pop();
          for(const frame of frames){
            if(!frame.startsWith("data: "))continue;
            const topic=frame.slice(6);
            if(topic==="connected"){
              if(started)for(const t of ["schedule","inbox","attendance"])invalidate(t);
              started=true;
            }else if(["schedule","inbox","attendance"].includes(topic))invalidate(topic);
          }
        }
      }catch{ /* The schedule also refreshes on focus and on a timer. */ }
      finally{if(!ctrl.signal.aborted)reconnect=setTimeout(listen,3000);}
    }
    listen();
    return ()=>{ctrl.abort();clearTimeout(reconnect);timers.forEach(clearTimeout);};
  },[api,token]);
  useEffect(()=>{
    let dialog,previous;
    const selector='button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[href],summary';
    const inspect=()=>{
      const next=[...document.querySelectorAll('.command-dialog,.sch-shade aside,.overlay .modal')].at(-1);
      if(dialog===next)return;
      if(dialog&&previous?.isConnected)previous.focus();
      dialog=next;
      if(!dialog)return;
      previous=document.activeElement;
      dialog.setAttribute("aria-modal","true");
      if(!dialog.hasAttribute("role"))dialog.setAttribute("role","dialog");
      if(!dialog.contains(previous))dialog.querySelector(selector)?.focus();
    };
    const observer=new MutationObserver(inspect);
    observer.observe(document.body,{childList:true,subtree:true});
    function keys(e){
      if(!dialog)return;
      if(e.key==="Escape")dialog.querySelector(".sch-shade button,[aria-label='Close form'],.command-search button")?.click();
      if(e.key!=="Tab")return;
      const controls=[...dialog.querySelectorAll(selector)].filter(el=>el.getClientRects().length);
      if(!controls.length)return;
      const first=controls[0],last=controls.at(-1);
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }
    document.addEventListener("keydown",keys);
    return ()=>{observer.disconnect();document.removeEventListener("keydown",keys);};
  },[]);
}
