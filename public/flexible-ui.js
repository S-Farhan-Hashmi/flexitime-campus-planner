import {renderWeeklyCalendar,renderSlotChoiceCards,renderWeeklyAttendance} from './scheduler.js?v=course-slots-swaps-20261211b';

const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayName=n=>days[Number(n)]||'—';
const slotOptions=()=>Array.from({length:8},(_,slot)=>`<option value="${slot}">${String(8+slot).padStart(2,'0')}:00</option>`).join('');

export async function studentDashboard({user,api,shell,pageHead,card,rows,esc}){
  const [week,attendance]=await Promise.all([api('/workspace/week'),api('/schedule/weekly-attendance')]);
  const assignments=(week.deadlines||[]).slice().sort((a,b)=>String(a.due_at).localeCompare(String(b.due_at)));
  const attendanceCard=card('Weekly class completion',renderWeeklyAttendance(attendance),`<span class="subtle">Week of ${esc(attendance.weekStart||week.weekStart)}</span>`);
  const assignmentCard=card('Assignments this week',rows(assignments,item=>`<div class="row assignment-row"><div><b>${esc(item.title)}</b><small>${esc(item.course_code)} · ${new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short'}).format(new Date(item.due_at))}</small></div><span class="badge ${esc(item.weight)}">${esc(item.weight)}</span></div>`,'No assignments due this week.'));
  const scheduleCard=card('Your class week',`<p class="subtle">Your class times are selected from teacher-published availability.</p><button class="btn primary" data-route="planner">Open weekly calendar →</button>`);
  shell(`${pageHead(`Welcome, ${esc(user.name.split(' ')[0])}`,`Classes completed and assignments due · week of ${esc(week.weekStart)} · ${esc(week.batch)}`)}<div class="grid">${attendanceCard}${assignmentCard}${scheduleCard}${card('Your workspace',`<div class="row"><span>Account</span><b>${esc(user.email)}</b></div><div class="row"><span>Time zone</span><b>Asia/Kolkata</b></div>`)}</div>`,'Overview');
}

export async function staffDashboard({user,api,shell,pageHead,card,rows,esc}){
  const week=await api('/workspace/week');
  const calendar=renderWeeklyCalendar(week,{faculty:user.role==='faculty'});
  const assignments=(week.deadlines||[]).slice().sort((a,b)=>String(a.due_at).localeCompare(String(b.due_at)));
  shell(`${pageHead(`Welcome, ${esc(user.name.split(' ')[0])}`,`Weekly schedule and assignment dates · week of ${esc(week.weekStart)}`)}<div class="grid">${card(user.role==='faculty'?'Teaching schedule':'Campus schedule',calendar)}${card('Assignments this week',rows(assignments,x=>`<div class="row"><div><b>${esc(x.title)}</b><small>${esc(x.course_code)} · ${new Date(x.due_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})}</small></div><span class="badge ${esc(x.weight)}">${esc(x.weight)}</span></div>`,'No assignments due this week.'))}${user.role==='coordinator'?`<div class="card wide action-row"><button class="btn" data-action="reset-demo">Reset demo data</button><a class="btn" href="/api/workspace/backup.json">Export backup</a><a class="btn" href="/api/workspace/export.csv">Export CSV</a></div>`:''}</div>`,'Overview');
}

export async function weeklyPlanner({user,api,shell,pageHead,card,field,esc}){
  const week=await api('/workspace/week');
  const assignmentBody=(week.deadlines||[]).length?(week.deadlines||[]).map(x=>`<div class="row"><div><b>${esc(x.title)}</b><small>${esc(x.course_code)} · ${new Date(x.due_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})}</small></div><span class="badge ${esc(x.weight)}">${esc(x.weight)}</span></div>`).join(''):'<p class="empty">No assignments due this week.</p>';
  if(user.role==='student'){
    const [choices,balance]=await Promise.all([api('/schedule/choices'),api('/planner/balance').catch(()=>({moves:[]}))]);
    // Render the calendar from the persisted choice records themselves. This keeps it
    // in sync immediately after Save timetable, including for newly enrolled students.
    week.classes=choices.courses.flatMap(course=>course.selectedOfferingIds.map(id=>{
      const offering=course.offerings.find(item=>item.id===id);
      return offering?{...offering,code:course.code,name:course.name}:null;
    }).filter(Boolean));
    const balanceBody=balance.moves?.length?`<div class="rows">${balance.moves.map(move=>`<div class="row"><span>${esc(move.title)}</span><b>${dayName(move.from)} → ${dayName(move.to)}</b></div>`).join('')}</div><button class="btn primary" data-action="apply-balance" data-moves='${JSON.stringify(balance.moves)}'>Apply suggested moves</button>`:'<p class="empty">Your personal tasks are already spread across the week.</p>';
    shell(`${pageHead('Weekly planner',`Calendar view · week of ${esc(week.weekStart)} · ${esc(week.batch)} · Asia/Kolkata`)}<section class="card calendar-card">${renderWeeklyCalendar(week)}</section>${card('Choose your weekly class slots',`<p class="subtle">Choose one available time for each numbered class meeting. Your selection must cover every required meeting and avoid timetable conflicts.</p><div class="slot-choice-list">${renderSlotChoiceCards(choices.courses)}</div>`)}${card('Assignments and deadlines',assignmentBody)}${card('Add a personal task',`<form data-form="task" class="inline-form">${field('title','Task')}<div class="field"><label>Moveable to</label><select name="weekday">${days.map((day,index)=>`<option value="${index}">${day}</option>`).join('')}</select></div><button class="btn primary">Add task</button></form>`)}${card('Auto-balance personal tasks',balanceBody)}`,'Weekly planner');
    return;
  }
  const availability=await api('/schedule/availability');
  const courseOptions=availability.courses.map(course=>`<option value="${course.id}" data-credits="${course.credits}">${esc(course.code)} · ${esc(course.name)} (${course.credits} classes/week)</option>`).join('');
  const firstCredits=Number(availability.courses[0]?.credits||1);
  const meetingOptions=credits=>Array.from({length:Number(credits)},(_,i)=>`<option value="${i+1}">Class ${i+1} of ${credits}</option>`).join('');
  shell(`${pageHead('Weekly teaching calendar','Set the time and capacity for each required class meeting.')}${card('Teaching calendar',renderWeeklyCalendar(week,{faculty:true}))}${card('Publish availability',`<p class="subtle">Courses require up to 4 weekly class meetings (Quantum and Electives: 3; DTL: 1). Select the meeting number, then publish its time. Each option respects teacher conflicts and 500-seat capacity.</p><form data-form="availability" class="availability-form"><div class="field"><label>Course</label><select id="availability-course" name="courseId" required>${courseOptions}</select></div><div class="field"><label>Class meeting</label><select id="availability-meeting" name="meetingNumber">${meetingOptions(firstCredits)}</select></div><div class="field"><label>Day</label><select name="weekday">${days.map((day,index)=>`<option value="${index}">${day}</option>`).join('')}</select></div><div class="field"><label>Start time</label><select name="slot">${slotOptions()}</select></div><div class="field"><label>Duration</label><select name="span">${[1,2,3,4].map(span=>`<option value="${span}">${span} ${span===1?'hour':'hours'}</option>`).join('')}</select></div>${field('capacity','Maximum students','number','min="1" max="500" value="30"')}${field('room','Room','text','value="TBA"')}<button class="btn primary">Publish time option</button></form>`)}${card('Assignments and deadlines',assignmentBody)}`,'Weekly schedule');
}

export async function facultyAttendance({api,shell,pageHead,card,esc,courseId}){
  const courses=(await api('/workspace/courses')).courses;
  const selected=courses.some(item=>item.id===courseId)?courseId:courses[0]?.id;
  if(!selected){shell(`${pageHead('Weekly attendance','Your assigned course rosters will appear here.')}${card('No courses yet','Ask the coordinator to assign a course to your faculty account.')}`,'Weekly attendance');return;}
  const roster=await api(`/schedule/weekly-attendance/roster/${selected}`);
  const chosen=courses.find(item=>item.id===selected);
  const list=roster.students.map(student=>`<div class="row attendance-roster-row"><div><b>${esc(student.name)}</b><small>${esc(student.email)} · requirement ${student.required_classes} classes this week</small></div><div class="attendance-entry"><select aria-label="Attended classes for ${esc(student.name)}" data-weekly-attended data-student="${student.student_id}">${Array.from({length:Number(student.required_classes)+1},(_,n)=>`<option value="${n}" ${n===Number(student.attended_classes)?'selected':''}>${n} / ${student.required_classes}</option>`).join('')}</select><button class="btn primary" data-action="save-weekly-attendance" data-student="${student.student_id}" data-course="${selected}">Save</button></div></div>`).join('');
  shell(`${pageHead('Weekly attendance','Record attended class meetings for this week. Weekly targets come from course credits.')}<section class="card"><div class="field"><label>Course</label><select id="weekly-attendance-course">${courses.map(course=>`<option value="${course.id}" ${course.id===selected?'selected':''}>${esc(course.code)} · ${esc(course.name)} · ${course.credits} classes/week</option>`).join('')}</select></div><div class="rows">${list||'<p class="empty">No enrolled students are listed for this course yet.</p>'}</div></section>`,'Weekly attendance');
}

export async function coordinatorAccounts({api,shell,pageHead,card,rows,field,esc,recentAccountNotice}){
  const [accounts,assignmentData]=await Promise.all([api('/workspace/users'),api('/schedule/faculty-courses')]);
  const facultyNames=new Map(assignmentData.faculty.map(item=>[item.id,item.name]));
  const assignmentForm=assignmentData.faculty.length&&assignmentData.courses.length?`<form data-form="course-assignment" class="inline-form"><div class="field"><label>Course</label><select name="courseId">${assignmentData.courses.map(course=>`<option value="${course.id}">${esc(course.code)} · ${esc(course.name)}${course.faculty_id?` · currently ${esc(facultyNames.get(course.faculty_id)||'Faculty')}`:' · unassigned'}</option>`).join('')}</select></div><div class="field"><label>Faculty member</label><select name="facultyId">${assignmentData.faculty.map(person=>`<option value="${person.id}">${esc(person.name)} · ${esc(person.email)}</option>`).join('')}</select></div><button class="btn primary">Assign course</button></form>`:'<p class="empty">Create a faculty account and add courses before assigning teaching slots.</p>';
  shell(`${pageHead('Campus accounts','Create student, faculty and coordinator accounts. Assign courses so faculty can publish class availability.')}<div class="grid">${card('Create account',`${recentAccountNotice||''}<form data-form="user" class="inline-form">${field('name','Full name')}${field('email','Email','email')}<div class="field"><label>Role</label><select name="role"><option value="faculty">Faculty</option><option value="coordinator">Coordinator</option><option value="student">Student</option></select></div>${field('batch','Student batch','text','value="CSE-F"')}<button class="btn primary">Create</button></form><div id="new-user-result"></div>`)}${card('Assign courses to faculty',`${assignmentForm}<div class="rows">${rows(assignmentData.courses.filter(course=>course.faculty_id),course=>`<div class="row"><b>${esc(course.code)} · ${esc(course.name)}</b><span>${esc(facultyNames.get(course.faculty_id)||'Faculty')}</span></div>`,'No course teaching assignments yet.')}</div>`)}${card('Campus accounts',rows(accounts.users||[],item=>`<div class="row"><div><b>${esc(item.name)} · ${esc(item.role)}</b><small>${esc(item.email)}${item.batch?` · ${esc(item.batch)}`:''}</small></div><button class="btn" data-action="toggle-user" data-id="${item.id}" data-active="${!item.active}">${item.active?'Deactivate':'Reactivate'}</button></div>`))}</div>`,'Accounts');
}
