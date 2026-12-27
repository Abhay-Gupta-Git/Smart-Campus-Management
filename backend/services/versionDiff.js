const {parse}=require("./allocation");
function diff(previous,next) {
  function index(csv) {
    const rows=parse(csv);
    if(!rows)return null;
    const byKey=new Map(rows.map(row=>[row.courseCode+" / "+row.section,row]));
    return byKey.size===rows.length?byKey:null;
  }
  const a=index(previous),b=index(next);
  if(!a||!b)return null;
  const changes=[];
  for(const label of new Set([...a.keys(),...b.keys()])){
    const old=a.get(label),row=b.get(label);
    if(!old||!row){changes.push({label,kind:old?"Removed":"Added"});continue;}
    const fields=Object.keys(row).filter(k=>k!=="line"&&JSON.stringify(old[k])!==JSON.stringify(row[k]));
    if(fields.length)changes.push({label,kind:fields.some(k=>["room","day","startTime","endTime"].includes(k))?"Moved":"Modified",fields});
  }
  return changes;
}
module.exports=diff;
