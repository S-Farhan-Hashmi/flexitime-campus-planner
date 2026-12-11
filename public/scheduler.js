const esc=value=>{const el=document.createElement('span');el.textContent=value??'';return el.innerHTML};
const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayName=n=>days[Number(n)]||'—';
const clock=slot=>`${String(8+Number(slot)).padStart(2,'0')}:00`;

export function renderWeeklyCalendar(data,{faculty=false}={}){
  const start=new Date(`${data.weekStart}T00:00:00Z`);
  const headers=days.map((day,index)=>{const date=new Date(start);date.setUTCDate(date.getUTCDate()+index);return `<div class="calendar-day-head" style="grid-column:${index+2};grid-row:1"><b>${day.slice(0,3)}</b><small>${new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'}).format(date)}</small></div>`}).join('');
  const allDay=days.map((_,index)=>{
    const date=new Date(start);date.setUTCDate(date.getUTCDate()+index);const key=date.toISOString().slice(0,10);
    const due=(data.deadlines||[]).filter(item=>item.due_date===key).map(item=>`<div class="calendar-assignment ${item.weight==='major'?'major':''}" title="${esc(item.title)}">▧ ${esc(item.title)}</div>`).join('');
    const tasks=!faculty?(data.tasks||[]).filter(item=>Number(item.weekday)===index&&item.slot==null).map(item=>`<div class="calendar-assignment personal">✦ ${esc(item.title)}</div>`).join(''):'';
    return `<div class="calendar-allday" style="grid-column:${index+2};grid-row:2">${due}${tasks||(!due?'<span class="calendar-empty">No assignments</span>':'')}</div>`;
  }).join('');
  const timeRows=Array.from({length:8},(_,slot)=>`<div class="calendar-time" style="grid-column:1;grid-row:${slot+3}">${clock(slot)}</div>${days.map((_,day)=>`<div class="calendar-cell" style="grid-column:${day+2};grid-row:${slot+3}"></div>`).join('')}`).join('');
  const classes=(data.classes||[]).map(item=>{
    const day=Number(item.weekday),slot=Number(item.slot),span=Math.max(1,Number(item.span)||1);
    if(day<0||day>5||slot<0||slot>7)return '';
    const teacherTools=faculty?`<button type="button" class="calendar-remove" data-action="remove-availability" data-id="${item.id}" aria-label="Cancel class">×</button>`:'';
    return `<article class="calendar-event ${faculty?'faculty-event':'class-event'}" style="grid-column:${day+2};grid-row:${slot+3}/span ${Math.min(span,8-slot)}"><b>${esc(item.code)} · ${esc(item.name)}</b><span>${clock(slot)}–${clock(slot+span)} · ${esc(item.room||'Room TBA')}</span>${teacherTools}</article>`;
  }).join('');
  return `<div class="calendar-scroll"><div class="calendar-grid"><div class="calendar-corner" style="grid-column:1;grid-row:1">TIME</div>${headers}<div class="calendar-allday-label" style="grid-column:1;grid-row:2">DUE</div>${allDay}${timeRows}${classes}</div></div>`;
}

export function renderSlotChoiceCards(courses){
  return courses.map(course=>{
    const groups=Array.from({length:Number(course.credits)},(_,index)=>index+1).map(meeting=>{
      const offerings=course.offerings.filter(item=>Number(item.meetingNumber)===meeting);
      const options=offerings.map(item=>{const full=Number(item.enrolled)>=Number(item.capacity);return `<label class="slot-option ${item.selected?'selected':''} ${full&&!item.selected?'full':''}"><input type="radio" name="meeting-${course.id}-${meeting}" data-slot-choice data-course="${course.id}" value="${item.id}" ${item.selected?'checked':''} ${full&&!item.selected?'disabled':''}><span><b>${dayName(item.weekday)} · ${clock(item.slot)}–${clock(Number(item.slot)+Number(item.span))}</b><small>${esc(item.room||'Room TBA')} · ${item.enrolled}/${item.capacity} seats${full&&!item.selected?' · Full':''}</small></span></label>`}).join('');
      return `<section class="meeting-choice"><h3>Class ${meeting} of ${course.credits}</h3><div class="slot-option-grid">${options||'<p class="empty">Your teacher has not published a time for this class meeting yet.</p>'}</div></section>`;
    }).join('');
    return `<article class="slot-choice-course" data-course-card="${course.id}"><div class="slot-choice-head"><div><b>${esc(course.code)} · ${esc(course.name)}</b><small>${course.credits} weekly classes required · <span data-choice-count="${course.id}">${course.selectedOfferingIds.length}</span> selected</small></div><button type="button" class="btn primary" data-action="save-schedule-choice" data-course="${course.id}">Save timetable</button></div><div class="meeting-choice-list">${groups}</div></article>`;
  }).join('');
}

export function renderWeeklyAttendance(data){
  const pct=data.total.required?Math.round(data.total.attended/data.total.required*100):0;
  const courses=data.courses.map(course=>{const target=Number(course.required_classes),done=Number(course.attended_classes);return `<article class="attendance-course"><div class="attendance-course-head"><div><b>${esc(course.code)} · ${esc(course.name)}</b><small>${done} of ${target} classes attended this week</small></div><strong>${done}/${target}</strong></div><div class="attendance-track"><i style="width:${target?Math.min(100,done/target*100):0}%"></i></div></article>`}).join('');
  return `<div class="attendance-summary"><div><strong>${data.total.attended}</strong><span>attended</span></div><div class="attendance-total">of ${data.total.required} required this week</div><div class="attendance-track total"><i style="width:${pct}%"></i></div></div><div class="attendance-course-list">${courses||'<p class="empty">Course credits will appear after you are enrolled in courses.</p>'}</div>`;
}
