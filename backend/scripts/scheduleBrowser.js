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
  const entry=fs.readdirSync(path.join(dist,"assets")).find(name=>/^index-.*\.js$/.test(name));
  assert.ok(entry&&fs.readFileSync(path.join(dist,"assets",entry),"utf8").includes("http://localhost:5000/api"),"Build with the default local API URL");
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
    const item="[...document.querySelectorAll('.navitem')].find(x=>x.getAttribute('aria-label')==='"+label+"')";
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
    if(user.role==="admin")await shot("sign-in");
    await fill("input[name=email]",user.email);
    await fill("input[name=password]",password);
    await evaluate("document.querySelector('input[name=password]').form.requestSubmit()");
    await until("!!document.querySelector('.navitem')");
    await page("Overview");
    await shot(user.role+"-overview");
    await click(".intel form button");
    await until("!!document.querySelector('.intel .answer')");
    await shot("copilot-"+user.role);
    if(user.role==="faculty"){
      await fill(".intel form input","Extra lecture 2030-01-28 between 13:00 and 15:00");
      await click(".intel form button");
      await press("CS / Winter");
      await until("!!document.querySelector('.intel .answer button[aria-pressed]')");
      await click(".intel .answer button[aria-pressed]");
      await until("!!document.querySelector('.intel .answer>button')");
      await shot("copilot-confirm");
      await press("Confirm extra lecture");
      await until("document.querySelector('.intel').innerText.includes('Extra lecture scheduled')");
    }
    if(user.role==="student"){
      await fill(".intel form input","My timetable 2030-01-28");
      await click(".intel form button");
      await until("document.querySelector('.intel').innerText.includes('13:00 - 14:00 / CS')");
      await shot("copilot-enrolled");
      await page("Attendance");
      await until("document.body.innerText.includes('unmarked meetings')");
      await shot("attendance-plan");
      await page("Overview");
    }
    if(user.role==="admin"){
      await fill(".intel form input","Find a laboratory for 25 students 2030-01-09 between 09:00 and 10:00");
      await click(".intel form button");
      await until("document.querySelector('.intel').innerText.includes('suitable rooms')");
      await shot("copilot-rooms");
      await click(".review summary");
      await press("Run review");
      await until("document.querySelector('.review').innerText.includes('recent checks')");
      await shot("operations-review");
      for(const label of ["Activity history","Analytics","Students","Faculty","Technicians","Attendance","Room bookings","Room recommendations","Notices","Complaints"]){
        await page(label);
        await until("!!document.querySelector('.pageheading h1')");
        await shot("admin-"+label.toLowerCase().replaceAll(" ","-"));
      }
    }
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
        await evaluate("[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('What-if lab')).click()");
        await until("document.querySelector('[aria-label=\"Simulated room\"]').options.length>1");
        await choose('[aria-label="Change to simulate"]',"Raise minimum group size");
        await press("Run simulation");
        await until("document.body.innerText.includes('Hypothetical inventory')");
        await evaluate("document.querySelector('[aria-label=\"Change to simulate\"]').scrollIntoView({block:'center'})");
        await shot("what-if");
        await evaluate("[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('What-if lab')).click()");
        await press("Preview allocations");
        await until("document.querySelector('details.sch').innerText.includes('1 ready')");
        await evaluate("document.querySelector('details.sch').scrollIntoView()");
        await shot("allocation-preview");
        await until("!!document.querySelector('.intel-grid')");
        await evaluate("document.querySelector('.intel-grid').scrollIntoView({block:'center'})");
        await shot("strategy-comparison");
        await press("Confirm & publish");
        await until("document.querySelector('details.sch').innerText.includes('Published 1')");
        await fill(".sch input[type=date]","2030-01-29");
        await until("document.querySelector('.sch-week strong').textContent.includes('29 Jan')");
        await until("!!document.querySelector('.sch-week article.weekly button')");
        await evaluate("document.querySelector('.sch-week article.weekly').dispatchEvent(new DragEvent('dragstart',{dataTransfer:window.dragData=new DataTransfer(),bubbles:true}))");
        await until("!!document.querySelector('.drop-day')");
        await evaluate("document.querySelector('.drop-day').dispatchEvent(new DragEvent('drop',{dataTransfer:window.dragData,bubbles:true,cancelable:true}))");
        await until("document.querySelector('section.sch fieldset').innerText.includes('2030-01-30')");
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
    await until("document.querySelectorAll('.sch-card').length>=7");
    if(mobile){
      await click(".sch-filters summary");
      await fill(".sch-filters input[placeholder='Find a room']","Studio");
      await until("document.querySelectorAll('.sch-card').length===1");
      await press("Clear filters");
      await click(".sch-filters summary");
    }
    await shot(user.role+"-rooms");
    if(user.role==="admin"){
      for(const width of [360,390,768,1024,1440,1920]){
        await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<760});
        await delay(200);
        const excess=await evaluate("document.documentElement.scrollWidth-innerWidth");
        console.log("Room board",width,"overflow",excess);
        if(width===360||width===768)await shot("explorer-"+width);
      }
      await send("Emulation.setDeviceMetricsOverride",{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    }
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
      await until("document.querySelectorAll('.sch-card').length===8");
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
