const mongoose=require("mongoose");
const {protect}=require("../middleware/authMiddleware");
const clients=new Set();
let stream;
function watch(){
  if(stream)return;
  const current=mongoose.connection.db.watch([{$match:{
    "ns.coll":{$in:["rooms","buildings","campusclasses","facultyblocks","notifications","bookings","complaints","attendances"]},
    operationType:{$in:["insert","update","replace","delete"]}
  }}],{fullDocument:"updateLookup"});
  stream=current;
  current.on("change",event=>{
    const notification=event.ns.coll==="notifications";
    for(const client of clients){
      if(notification&&String(event.fullDocument?.recipient)!==client.user)continue;
      if(event.ns.coll==="attendances" && client.role!=="admin" && ![event.fullDocument?.student,event.fullDocument?.markedBy].some(x=>String(x)===client.user))continue;
      if(!client.res.write("data: "+(notification?"inbox":event.ns.coll==="attendances"?"attendance":"schedule")+"\n\n"))client.res.end();
    }
  });
  current.on("error",()=>{
    if(stream!==current)return;
    stream=null;
    for(const c of clients)c.res.end();
    current.close().catch(()=>{});
  });
}
module.exports=function live(app){
  app.get("/api/live",protect,(req,res)=>{
    watch();
    const client={res,user:req.user.id,role:req.user.role};
    clients.add(client);
    res.set({"Content-Type":"text/event-stream","Cache-Control":"no-store","X-Accel-Buffering":"no"});
    res.write("data: connected\n\n");
    const beat=setInterval(()=>res.write(": ping\n\n"),15000);
    const renew=setTimeout(()=>res.end(),60000);
    res.on("close",()=>{
      clearInterval(beat);clearTimeout(renew);clients.delete(client);
      if(!clients.size&&stream){const old=stream;stream=null;old.close().catch(()=>{});}
    });
  });
};
