// Optional browser smoke test. Called only by the isolated replica-set scenario.
const fs=require("node:fs");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {setTimeout:delay}=require("node:timers/promises");
const crypto=require("node:crypto");
const assert=require("node:assert/strict");
module.exports=async function browser(t,dir,host,origin,users) {
  const dist=path.resolve(__dirname,"../../frontend/dist");
  const output=path.resolve(__dirname,"../../docs/screenshots");
  fs.mkdirSync(output,{recursive:true});
  const password=crypto.randomBytes(18).toString("hex");
  const hashed=await require("../utils/password").hashPassword(password,5);
  await require("../models/User").updateMany({_id:{$in:users.map(u=>u.id)}},{$set:{password:hashed}});
  host.get(/^\/assets\/[^/]+\.js$/,(req,res)=>{
    const js=fs.readFileSync(path.join(dist,"assets",path.basename(req.path)),"utf8");
    res.type("js").send(js.replaceAll("http://localhost:5000/api",origin+"/api"));
  });
  host.use(require("express").static(dist));
  const profile=path.join(dir,"chrome");
  const chrome=spawn(process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",[
    "--headless=new","--disable-gpu","--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND","--disable-background-networking","--no-first-run","--disable-sync","--no-default-browser-check",
    "--user-data-dir="+profile,"--remote-debugging-port=0","about:blank"],{windowsHide:true,stdio:"ignore"});
  t.after(()=>chrome.kill());
  const portFile=path.join(profile,"DevToolsActivePort");
  for(let i=0;i<100&&!fs.existsSync(portFile);i++)await delay(100);
  const port=fs.readFileSync(portFile,"utf8").split(/\r?\n/)[0];
  const pages=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  const socket=new WebSocket(pages.find(p=>p.type==="page").webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  t.after(()=>socket.close());
  let seq=0;
  const pending=new Map();
  socket.onmessage=e=>{
    const msg=JSON.parse(e.data);
    if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}
  };
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++seq;
      const timer=setTimeout(()=>reject(Error("Timeout "+method+" #"+id)),8000);
      pending.set(id,msg=>{clearTimeout(timer);if(msg.error)reject(Error(msg.error.message));else resolve(msg.result);});
      socket.send(JSON.stringify({id,method,params}));
    });
  }
  async function evaluate(expression){
    const r=await send("Runtime.evaluate",{expression,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||"Page exception");
    return r.result.value;
  }
  async function until(expression){
    for(let i=0;i<80;i++){if(await evaluate(expression))return;await delay(100);}
    throw Error("Missing "+expression+" "+await evaluate("document.body.innerText.slice(-700)"));
  }
  const click=selector=>evaluate("document.querySelector("+JSON.stringify(selector)+").click()");
  async function page(label) {
    if(await evaluate("innerWidth<=760 && getComputedStyle(document.querySelector('.sidebar')).visibility==='hidden'")){
      assert.ok(await evaluate("document.querySelector('.menu-toggle').offsetWidth>0"));
      await click(".menu-toggle");
      await delay(300);
    }
    const item="[...document.querySelectorAll('.navitem')].find(x=>x.textContent.trim()==='"+label+"')";
    await until("!!"+item);
    await evaluate(item+".click()");
    await delay(350);
  }
  async function shot(name){
    await delay(300);
    const {data}=await send("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(output,name+".png"),Buffer.from(data,"base64"));
  }
  async function fill(selector,value) {
    await evaluate("(()=>{let el=document.querySelector("+JSON.stringify(selector)+");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(value)+");el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})()");
  }
  async function press(text) {
    const selector="[...document.querySelectorAll('button')].find(b=>!b.disabled && b.textContent.trim().startsWith("+JSON.stringify(text)+"))";
    await until("!!"+selector);
    await evaluate(selector+".click()");
  }
  async function choose(selector,part){
    await evaluate("(()=>{const el=document.querySelector("+JSON.stringify(selector)+");el.value=[...el.options].find(o=>o.textContent.includes("+JSON.stringify(part)+")).value;el.dispatchEvent(new Event('change',{bubbles:true}))})()");
  }
  await send("Network.enable");
  await send("Network.setBlockedURLs",{urls:["https://*"]});
  await send("Page.navigate",{url:origin});
  await until("!!document.querySelector('input[name=email]')");
  for(const user of users){
    const mobile=user.role==="student";
    await send("Emulation.setDeviceMetricsOverride",{width:mobile?390:1440,height:mobile?844:960,deviceScaleFactor:1,mobile});
    await evaluate("localStorage.clear();localStorage.setItem('campusos-theme','"+(["faculty","technician"].includes(user.role)?"dark":"light")+"')");
    await send("Page.reload");
    await delay(500);
    await until("!!document.querySelector('input[name=email]')");
    await fill("input[name=email]",user.email);
    await fill("input[name=password]",password);
    await evaluate("document.querySelector('input[name=password]').form.requestSubmit()");
    await until("!!document.querySelector('.navitem')");
    if(user.role!=="technician"){
      await page("Classes");
      await until("!!document.querySelector('.sch-week')");
      await fill(".sch input[type=date]","2030-01-07");
      await until("!!document.querySelector('.sch-week article.move')");
      await shot(user.role+"-calendar");
      if(user.role==="admin"){
        await click("details.sch>summary");
        await until("document.querySelector('select[aria-label=\"Academic term\"]').options.length>1");
        await choose('select[aria-label="Academic term"]',"Winter");
        await evaluate("(()=>{const el=document.querySelector('textarea[aria-label]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,el.value+'CS,Browser,1@test.edu,Wednesday,15:00,16:00,20,Classroom,Internet,,2@test.edu');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
        await press("Save new draft");
        await until("document.querySelector('details.sch').innerText.includes('loaded')");
        await press("Preview allocations");
        await until("document.querySelector('details.sch').innerText.includes('1 ready')");
        await evaluate("document.querySelector('details.sch').scrollIntoView()");
        await shot("allocation-preview");
        await press("Confirm & publish");
        await until("document.querySelector('details.sch').innerText.includes('Published 1')");
        await fill(".sch input[type=date]","2030-01-29");
        await until("document.querySelector('.sch-week strong').textContent.includes('29 Jan')");
        await until("!!document.querySelector('.sch-week article.weekly button')");
        await click(".sch-week article.weekly button");
        await choose("section.sch fieldset select","next seven days");
        await press("Find slots");
        await until("document.querySelector('section.sch fieldset').innerText.includes('Confirm 2030-01-30')");
        await evaluate("document.querySelector('section.sch fieldset').scrollIntoView({block:'center'})");
        await shot("cross-date-repair");
        await press("Confirm 2030-01-30");
        await until("document.querySelector('.sch-week strong').textContent.includes('30 Jan') && !!document.querySelector('.sch-week article.move')");
      }
      if(user.role==="faculty"){
        await choose('select[aria-label="Schedule extra lecture"]',"CS / Winter");
        await fill(".sch fieldset input[type=date]","2030-01-16");
        await press("Find slots");
        await press("Confirm 08:00");
        await until("!!document.querySelector('.sch-week article.extra')");
        await click(".sch-week article.extra button");
        await press("Confirm cancellation");
        await until("document.querySelector('.sch-week article.cancel') && !document.querySelector('.sch-week article.extra')");
      }
      await press("Day");
    }
    await page("Classrooms");
    await until("!!document.querySelector('.sch-card')");
    await fill(".sch input[type=date]","2030-01-07");
    await evaluate("[...document.querySelectorAll('.sch-scale button')].find(b=>b.textContent==='08:00').click()");
    await until("document.querySelectorAll('.sch-card').length>=3");
    await fill(".sch input[type=time]","07:30");
    await until("document.querySelectorAll('.sch-card').length>=6");
    if(mobile){
      await click(".sch-filters summary");
      await fill(".sch-filters input[placeholder='Find a room']","Studio");
      await until("document.querySelectorAll('.sch-card').length===1");
      await press("Clear filters");
      await click(".sch-filters summary");
    }
    await shot(user.role+"-rooms");
    await click(".sch-card");
    await until("!!document.querySelector('.sch-shade aside')");
    if(user.role==="admin")await shot("room-detail");
    assert.equal(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+2"),true,user.role+" horizontal overflow");
    await click(".sch-shade summary");
    await until("document.querySelectorAll('.sch-shade details section').length===7");
    await click(".sch-shade button");
    if(user.role==="admin"){
      await click(".pageheading .primary");
      await until("!!document.querySelector('.modal input[name=name]')");
      for(const [name,value] of Object.entries({name:"Studio",building:"West",floor:"1",capacity:"48",facilities:"Audio, Projector",opens:"08:00",closes:"19:00"}))
        await fill(".modal input[name="+name+"]",value);
      await click(".modal .modal-actions .primary");
      await until("document.querySelectorAll('.sch-card').length===7");
      await click("details.sch > summary");
      await until("document.querySelector('select[name=room]').textContent.includes('Studio')");
      await choose("select[name=room]","Studio");
      for(const [name,value] of Object.entries({date:"2030-01-08",startTime:"13:00",endTime:"14:00"}))
        await fill("details.sch input[name="+name+"]",value);
      await press("Preview impact");
      await press("Confirm maintenance");
      await until("document.querySelector('details.sch').innerText.includes('Maintenance updated')");
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'k'}))");
      await until("!!document.querySelector('.command-search input')");
      await fill(".command-search input","Studio");
      await until("document.querySelector('.command-results').innerText.includes('West')");
      await click(".command-search button");
    }
    console.log("Browser verified",user.role);
  }
};
