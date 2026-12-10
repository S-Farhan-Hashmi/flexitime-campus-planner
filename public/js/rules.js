// All product constraints live here so each role uses the same rules.
export function dayScore(state, day) {
  const classes=state.timetable.filter(x=>x.day===day); let hours=0, labs=0, consecutive=0, run=0;
  const occupied=new Set();
  for(const x of classes){const c=state.courses.find(v=>v.id===x.course);const span=x.span||1;hours+=span; if(c?.lab)labs+=span;for(let i=0;i<span;i++)occupied.add(x.slot+i);}
  for(let i=0;i<7;i++){if(i===4)run=0; // lunch breaks a consecutive-class run
    if(occupied.has(i)){run++;if(run>state.rules.maxConsecutive)consecutive++;}else run=0;}
  const deadlines=state.deadlines.filter(x=>x.day===day);const deadlinePoints=deadlines.reduce((a,x)=>a+(x.type==='CIE'?24:x.weight==='major'?17:7)+(Number.isFinite(new Date(x.due).getTime())&&new Date(x.due).getHours()<10?5:0),0);
  const free=state.freePeriods.filter(x=>x.day===day).reduce((a,x)=>a+Math.min(1,(x.bookings?.length||0)>0?1:0.4),0);
  const score=Math.max(0,Math.min(100,Math.round(hours*5+labs*3+consecutive*5+deadlinePoints-free*5)));
  return {score,label:score>=75?'Overloaded':score>=48?'Busy':'Balanced',classes:hours,labs,deadlines:deadlines.length};
}
export function allScores(s){return s.days.map((_,i)=>dayScore(s,i));}
export function countMajor(s,day,except){return s.deadlines.filter(d=>d.day===day&&d.weight==='major'&&d.id!==except).length;}
export function bestDates(s,deadline){return s.days.map((name,day)=>({day,name,...dayScore(s,day)})).filter(x=>x.day!==5&&x.day!==deadline.day&&countMajor(s,x.day,deadline.id)<s.rules.maxMajorPerDay).sort((a,b)=>a.score-b.score).slice(0,3);}
export function validateDeadline(s,d){
  const errors=[];
  if(!d||!String(d.title||'').trim())errors.push('A deadline title is required');
  const day=Number(d?.day);
  if(!Number.isInteger(day)||day<0||day>=s.days.length)errors.push('Choose a valid due day');
  if(d?.due&&Number.isNaN(new Date(d.due).getTime()))errors.push('Choose a valid due date');
  if(errors.length)return {ok:false,majorCount:0,alternatives:[],message:errors.join(' ')};
  const n=countMajor(s,day,d.id);const blocked=d.weight==='major'&&n>=s.rules.maxMajorPerDay;
  return {ok:!blocked,majorCount:n,alternatives:bestDates(s,d),message:blocked?`${s.days[day]} already has ${n} major deadline${n===1?'':'s'} (limit ${s.rules.maxMajorPerDay}).`:''};
}
export function attendanceInfo(course,min=75){const {held,present}=course.attendance,pct=held?present/held*100:100;const canMiss=Math.max(0,Math.floor((present-min*held/100)/(min/100)));const need=pct<min?Math.ceil((min*held/100-present)/(1-min/100)):0;return {pct:Math.round(pct),canMiss,need};}
export function validateSwap(s,swap){const reasons=[],from=swap?.from,to=swap?.to,c=s.courses.find(x=>x.id===swap?.course);if(!c)reasons.push('Course not found');if(!from||!to)reasons.push('Choose both class slots');if(from&&to){if(!Number.isInteger(from.day)||!Number.isInteger(from.slot)||!Number.isInteger(to.day)||!Number.isInteger(to.slot))reasons.push('Choose valid timetable slots');else{if(from.day===to.day&&from.slot===to.slot)reasons.push('Choose a different slot');const clash=s.timetable.find(x=>x.day===to.day&&to.slot>=x.slot&&to.slot<x.slot+(x.span||1)&&x.course!==swap.course);if(clash)reasons.push(`Clashes with ${s.courses.find(c=>c.id===clash.course)?.short||'another class or lab'}`);if(s.timetable.some(x=>x.day===to.day&&to.slot>=x.slot&&to.slot<x.slot+(x.span||1)&&x.course===swap.course&&x.id!==swap.classId))reasons.push('Target slot already has this course');if(s.days[to.day]==='Saturday')reasons.push('Saturday slots are reserved for labs and assessments');}}if(swap?.classId&&!s.timetable.some(x=>x.id===swap.classId&&x.course===swap.course))reasons.push('Original class no longer exists');if(swap?.status&&swap.status!=='Requested')reasons.push('Request is already processed');if(swap?.section){const section=s.sections.find(x=>x.id===swap.section);if(!section||section.seats<=s.rules.capacityBuffer)reasons.push('Target section is full or at its safety buffer');}const att=c&&attendanceInfo(c,s.rules.minAttendance);if(att&&att.pct<s.rules.minAttendance)reasons.push(`Attendance is ${att.pct}%, below the ${s.rules.minAttendance}% rule`);if(s.swaps.filter(x=>x.student==='Arjun Mehta'&&x.status!=='Rejected'&&x.status!=='Cancelled').length>=s.rules.swapQuota)reasons.push('Monthly swap quota reached');return {ok:reasons.length===0,reasons};}
export function balanceProposal(s){const working=structuredClone(s),before=allScores(working).map(x=>x.score),initialSpread=spread(before),moves=[];const movable=working.deadlines.filter(d=>d.personal||d.type==='personal task');for(const task of movable){const original=task.day;let best=original,bestSpread=spread(allScores(working).map(x=>x.score));for(let day=0;day<5;day++){if(day===original)continue;if(countMajor(working,day,task.id)>=working.rules.maxMajorPerDay)continue;task.day=day;const candidate=spread(allScores(working).map(x=>x.score));if(candidate<bestSpread){best=day;bestSpread=candidate;}}task.day=best;if(best!==original)moves.push({id:task.id,title:task.title,oldDay:original,proposedDay:best});}return {before,moves,after:allScores(working).map(x=>x.score),spreadBefore:initialSpread,spreadAfter:spread(allScores(working).map(x=>x.score))};}
function spread(values){const mean=values.reduce((a,b)=>a+b,0)/values.length;return Math.sqrt(values.reduce((a,v)=>a+(v-mean)**2,0)/values.length);}
