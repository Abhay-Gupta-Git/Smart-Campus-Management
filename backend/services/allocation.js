const { blocked, weekdays, isValidTime, intervalsOverlap, equipmentHasFault } = require("../utils/scheduleAvailability");
const {weeklyChanges,teaches,shift,weekday,today} = require("./calendar");
const columns = ["courseCode","section","faculty","day","startTime","endTime","capacity","type","equipment","room","students"];

function parse(csv) {
  if (typeof csv !== "string" || csv.length > 80000) return null;
  const [header,...lines] = csv.trim().split(/\r?\n/);
  const keys = header.split(",").map(k => k.trim());
  if (!lines.length || lines.length > 100 || keys.length !== columns.length + Number(keys.includes('meeting')) || columns.some(k => !keys.includes(k))) return null;
  return lines.map((line,i) => {
    const values = line.split(",").map(v => v.trim());
    const row = Object.fromEntries(keys.map((k,j) => [k,values[j] || ""]));
    if(row.meeting)row.section+=" / "+row.meeting;
    row.courseCode = row.courseCode.toUpperCase();
    row.faculty = row.faculty.toLowerCase();
    row.students = [...new Set(row.students.toLowerCase().split("|").filter(Boolean))];
    row.equipment = row.equipment.toLowerCase().split("|").map(v => v.trim()).filter(Boolean);
    row.line = i+2;
    if (values.length !== keys.length || line.includes('"')) row.error = "Expected plain comma-separated fields";
    else if (!row.courseCode || row.courseCode.length > 32 || !row.section || row.section.length > 32) row.error = "Check course and section";
    else if (!weekdays.includes(row.day) || !isValidTime(row.startTime) || !isValidTime(row.endTime) || row.startTime >= row.endTime) row.error = "Invalid weekday or time range";
    else if (!/^\d+$/.test(row.capacity) || +row.capacity < Math.max(1,row.students.length) || +row.capacity > 10000) row.error = "Invalid capacity or too many students";
    return row;
  });
}

function overlaps(a,b) {
  if (a.day !== b.day) return false;
  if (!isValidTime(b.startTime) || !isValidTime(b.endTime) || b.startTime>=b.endTime) return true;
  if (!intervalsOverlap(a.startTime,a.endTime,b.startTime,b.endTime)) return false;
  if (b.date && !teaches(a.term,b.date,a.startTime,a.endTime)) return false;
  if (!b.date && (a.term || b.term)) {
    let date = [today(),a.term?.start,b.term?.start].filter(Boolean).sort().pop();
    const end = [a.term?.end,b.term?.end].filter(Boolean).sort()[0];
    while (date <= end && (weekday(date) !== a.day || !teaches(a.term,date,a.startTime,a.endTime) ||
      !teaches(b.term,date,b.startTime,b.endTime) || b.changes?.some(x => x.date === date))) date = shift(date,1);
    if (date > end) return false;
  }
  return true;
}

function allocate(rows,{rooms,classes,users,bookings,holds,absences=[]},rank=null,variant=0) {
  const reservations=new Map();
  for(const booking of bookings){
    const key=String(booking.room);
    if(!reservations.has(key))reservations.set(key,[]);
    reservations.get(key).push(booking);
  }
  const accounts = new Map(users.map(u => [u.email,u]));
  const busy = [...classes,...weeklyChanges(classes)];
  const results = rows.map(r => {
    const result = {line:r.line, label:r.courseCode+" / "+r.section};
    const fail = error => ({...result,error});
    if (r.error) return fail(r.error);
    const subject = r.original || r.catalog || classes.find(c => c.courseCode === r.courseCode);
    if (!subject) return fail("Unknown course code");
    if (classes.some(c => c.courseCode === r.courseCode && (c.displaySection||c.section) === r.section && !c.supersededBy) ||
      rows.some(other => other !== r && other.courseCode === r.courseCode && other.section === r.section)) return fail("Duplicate course section");
    const teacher = accounts.get(r.faculty);
    if (teacher?.role !== "faculty" || (subject.department && teacher.department !== subject.department)) return fail("Check faculty email and department");
    if (r.students.some(email => accounts.get(email)?.role !== "student")) return fail("Unknown student email");
    const entry = {publication:r.publication,studyGroup:r.studyGroup,term:r.term,requiredType:r.type,requiredEquipment:r.equipment,courseName:subject.courseName, courseCode:r.courseCode, section:r.section, department:teacher.department,
      faculty:String(teacher._id), enrolledStudents:r.students.map(e => String(accounts.get(e)._id)),
      day:r.day,startTime:r.startTime,endTime:r.endTime,maxEnrollment:+r.capacity};
    if(absences.some(a=>String(a.faculty)===entry.faculty&&overlaps(entry,a)))return fail("Faculty unavailable");
    let options = rooms.filter(room => (!r.room || String(room._id) === r.room) && String(room._id) !== String(r.original?.room));
    if (r.original) result.previous = String(r.original.room);
    if (!options.length) return fail("No matching room");
    options = options.filter(room => room.capacity >= +r.capacity);
    if (!options.length) return fail("Insufficient seats");
    options = options.filter(room => (!r.type || room.type === r.type) && r.equipment.every(item =>
      [...room.facilities,...room.equipment.filter(e => e.status === "Working").map(e => e.type)].some(v => v.toLowerCase() === item)));
    if (!options.length) return fail("Room type or equipment mismatch");
    options = options.filter(room => room.available && !blocked(room,r) && !room.maintenanceHold && !equipmentHasFault(room) && !holds.has(String(room._id)));
    if (!options.length) return fail("Closed or under maintenance");
    options = options.filter(room => !reservations.get(String(room._id))?.some(b => overlaps(r,b)));
    if (!options.length) return fail("Approved reservation");
    return {...result,entry,options};
  });
  const pending = results.filter(x => x.entry);
  let added=busy;
  while (pending.length) {
    for (const x of pending) {
      if(x.error)continue;
      const conflicts = added.filter(b => overlaps(x.entry,b));
      const occupied=new Set(conflicts.map(b=>String(b.room)));
      x.options = x.options.filter(room => !occupied.has(String(room._id)));
      if (conflicts.some(b => String(b.faculty) === x.entry.faculty)) x.error = "Faculty overlap";
      else if (conflicts.some(b => b.enrolledStudents.some(id => x.entry.enrolledStudents.includes(String(id))))) x.error = "Student overlap";
      else if (!x.options.length) x.error = "Rooms already scheduled";
    }
    pending.sort((a,b) => a.options.length-b.options.length || (variant%2?b.line-a.line:a.line-b.line));
    const x = pending.shift();
    const scores=rank?new Map(x.options.map(r=>[r,rank(x.entry,r)])):null;
    const [room] = x.options.sort((a,b) => (scores?scores.get(a)-scores.get(b):0) || a.capacity-b.capacity || String(a._id).localeCompare(String(b._id)));
    delete x.options;
    added=[];
    if (x.error) delete x.entry;
    else {
      x.entry.room = String(room._id);
      x.roomCapacity=room.capacity;
      x.roomType=room.type;
      x.location = room.building+" · "+room.name;
      added.push(x.entry);
    }
  }
  return results;
}
module.exports = {parse,allocate};
