// A deliberately busy demo week makes the product story visible at first glance.
export const seed = {
  version: 1,
  demoStudents: 60,
  user: { name: 'Arjun Mehta', usn: '1RV24CS042', batch: 'CSE-F', semester: 4 },
  faculty: [{id:'f1',name:'Dr. Ananya Rao'},{id:'f2',name:'Prof. Kiran Shetty'},{id:'f3',name:'Dr. Meera Nair'},{id:'f4',name:'Prof. Rahul Das'}],
  courses: [
    {id:'dsa',name:'Data Structures & Algorithms',short:'DSA',credits:4,faculty:'Dr. Ananya Rao',room:'EC-204',color:'mint',attendance:{held:24,present:19}},
    {id:'dbms',name:'Database Management Systems',short:'DBMS',credits:4,faculty:'Prof. Kiran Shetty',room:'EC-308',color:'blue',attendance:{held:24,present:18}},
    {id:'os',name:'Operating Systems',short:'OS',credits:4,faculty:'Dr. Meera Nair',room:'EC-205',color:'violet',attendance:{held:22,present:19}},
    {id:'math',name:'Discrete Maths & Linear Algebra',short:'Maths',credits:4,faculty:'Dr. Ananya Rao',room:'EC-101',color:'yellow',attendance:{held:20,present:17}},
    {id:'cn',name:'Computer Networks',short:'CN',credits:3,faculty:'Prof. Rahul Das',room:'EC-202',color:'coral',attendance:{held:20,present:17}},
    {id:'dbmslab',name:'DBMS Laboratory',short:'DBMS Lab',credits:2,faculty:'Prof. Kiran Shetty',room:'Lab 3',color:'blue',lab:true,attendance:{held:10,present:9}},
    {id:'soft',name:'Soft Skills & UHV',short:'UHV',credits:2,faculty:'Ms. Kavya Rao',room:'Seminar 2',color:'pink',attendance:{held:12,present:11}},
    {id:'project',name:'Mini-Project Studio',short:'Project',credits:2,faculty:'Prof. Rahul Das',room:'Innovation Hub',color:'lavender',attendance:{held:8,present:8}}
  ],
  days:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
  slots:[
    {id:0,label:'8:30 – 9:30',start:8.5},{id:1,label:'9:30 – 10:30',start:9.5},{id:2,label:'10:45 – 11:45',start:10.75},{id:3,label:'11:45 – 12:45',start:11.75},{id:4,label:'1:30 – 2:30',start:13.5},{id:5,label:'2:30 – 3:30',start:14.5},{id:6,label:'3:30 – 4:30',start:15.5}],
  timetable:[
    {id:'c1',day:0,slot:0,course:'dsa'},{id:'c2',day:0,slot:1,course:'dsa'},{id:'c3',day:0,slot:2,course:'math'},{id:'c4',day:0,slot:3,course:'math'},{id:'c5',day:0,slot:4,course:'dbms'},{id:'c6',day:0,slot:5,course:'os'},
    {id:'c7',day:1,slot:0,course:'cn'},{id:'c8',day:1,slot:2,course:'soft'},{id:'c9',day:1,slot:4,course:'project'},
    {id:'c10',day:2,slot:0,course:'os'},{id:'c11',day:2,slot:1,course:'os'},{id:'c12',day:2,slot:2,course:'dbms'},{id:'c13',day:2,slot:4,course:'cn'},{id:'c14',day:2,slot:5,course:'math'},
    {id:'c15',day:3,slot:0,course:'dsa'},{id:'c16',day:3,slot:1,course:'dsa'},{id:'c17',day:3,slot:2,course:'dbmslab',span:2},{id:'c18',day:3,slot:4,course:'math'},{id:'c19',day:3,slot:5,course:'cn'},
    {id:'c20',day:4,slot:0,course:'dbms'},{id:'c21',day:4,slot:1,course:'os'},{id:'c22',day:4,slot:2,course:'soft'},{id:'c23',day:4,slot:4,course:'project'},{id:'c24',day:4,slot:5,course:'cn'},
    {id:'c25',day:5,slot:0,course:'math'},{id:'c26',day:5,slot:2,course:'dbms'},{id:'c27',day:5,slot:4,course:'dbmslab',span:2}
  ],
  freePeriods:[{id:'fp1',day:1,slot:1,seats:8,bookings:[{student:'s1',category:'Self-Study'}]},{id:'fp2',day:1,slot:3,seats:2,bookings:[{student:'s7',category:'Project'},{student:'s8',category:'Club'}]},{id:'fp3',day:2,slot:3,seats:6,bookings:[]},{id:'fp4',day:4,slot:3,seats:5,bookings:[{student:'s1',category:'Rest'}]},{id:'fp5',day:5,slot:1,seats:8,bookings:[]}],
  deadlines:[
    {id:'d1',title:'Trees & Graphs Problem Set',course:'dsa',type:'assignment',weight:'major',day:3,due:'2026-12-17T17:00',status:'In progress',progress:65,owner:'f1'},
    {id:'d2',title:'DBMS Lab Record 06',course:'dbmslab',type:'lab record',weight:'major',day:3,due:'2026-12-17T17:00',status:'Todo',progress:0,owner:'f2'},
    {id:'d3',title:'Operating Systems CIE 2',course:'os',type:'CIE',weight:'major',day:3,due:'2026-12-17T10:00',status:'Todo',progress:0,owner:'f3'},
    {id:'d4',title:'CN Routing Quiz',course:'cn',type:'quiz',weight:'minor',day:1,due:'2026-12-15T11:00',status:'In progress',progress:30,owner:'f4'},
    {id:'d5',title:'Mini-Project Milestone 2',course:'project',type:'project milestone',weight:'major',day:4,due:'2026-12-18T16:00',status:'Todo',progress:0,owner:'f4'},
    {id:'d6',title:'Normalization worksheet',course:'dbms',type:'assignment',weight:'minor',day:5,due:'2026-12-19T18:00',status:'Todo',progress:0,owner:'f2'},
    {id:'d7',title:'Review DBMS CIE notes',course:'os',type:'personal task',weight:'minor',day:3,due:'2026-12-17T18:00',status:'Todo',progress:0,personal:true}
  ],
  swaps:[{id:'sw1',student:'Nisha Kulkarni',usn:'1RV24CS031',course:'dsa',from:{day:0,slot:0},to:{day:5,slot:0},reason:'Medical appointment on Monday morning',status:'Requested',created:Date.now()-3600000}],
  preferences:[], wellbeing:[{date:'2026-12-08',sleep:6,stress:7,energy:4},{date:'2026-12-09',sleep:6.5,stress:6,energy:5}],
  announcements:[],notifications:[{id:'n1',title:'Thursday is overloaded',body:'Three major deadlines land on Thursday. Plan ahead or ask faculty to spread them.',time:Date.now(),read:false}],
  poll:null, clubPoints:18, rules:{maxMajorPerDay:1,hardBlock:true,maxConsecutive:3,minFreePeriods:2,swapWindowHours:24,swapQuota:3,minAttendance:75,capacityBuffer:2},
  activities:[{id:'a1',name:'Code for Bengaluru',date:'2026-12-20',points:8,registered:false},{id:'a2',name:'RVCE Hacknight',date:'2026-12-22',points:5,registered:true},{id:'a3',name:'Campus clean-up',date:'2026-12-27',points:4,registered:false}],
  views:{},
  sections:[{id:'A',teacher:'Dr. Ananya Rao',seats:4},{id:'B',teacher:'Prof. S. Iyer',seats:7}]
};
