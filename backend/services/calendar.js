const days = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const campusNow = () => new Date(Date.now()+330*60000).toISOString();
const today = () => campusNow().slice(0,10);
const shift = (date,n) => new Date(Date.parse(date+"T00:00Z")+86400000*n).toISOString().slice(0,10);
const weekday = date => days[new Date(date+"T00:00Z").getUTCDay()];
const minutes = time => Number(time.slice(0,2))*60+Number(time.slice(3));
const clock = n => String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
function teaches(term,date,start,end) {
  return !term || (date >= term.start && date <= term.end && term.days.includes(weekday(date)) &&
    (!term.breakStart || end<=term.breakStart || start>=term.breakEnd) && !term.holidays.includes(date) && start >= term.open && end <= term.close);
}
function occurrence(c,date) {
  if(c.term && (date<c.term.start || date>c.term.end))return null;
  const change = c.changes?.find(x => x.date === date);
  if (change?.kind === "cancel") return null;
  if (change) return {...c,faculty:change.faculty||c.faculty,requiredEquipment:[...(c.requiredEquipment||[]),...(change.requirements||[])],room:change.room,startTime:change.startTime,endTime:change.endTime,kind:change.kind,date};
  if (weekday(date) !== c.day || !teaches(c.term,date,c.startTime,c.endTime)) return null;
  const historical=c.roomHistory?.find(r=>date<r.until);
  return {...c,room:historical?.room||c.room,date,kind:"weekly"};
}
function onDate(date) {
  return {$or:[{day:weekday(date)},{"changes.date":date}]};
}
function dayEvents(classes,date) {
  return classes.map(c => occurrence(c,date)).filter(Boolean);
}
function weeklyChanges(classes) {
  return classes.flatMap(c => (c.changes || []).filter(x => x.kind !== "cancel" && x.date >= today())
    .map(x => ({...occurrence(c,x.date),day:weekday(x.date)})));
}
module.exports = {days,today,campusNow,shift,weekday,minutes,clock,teaches,occurrence,onDate,dayEvents,weeklyChanges};
