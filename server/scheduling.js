export function slotsOverlap(left,right){
  return Number(left.weekday)===Number(right.weekday)
    && Number(left.slot)<Number(right.slot)+Number(right.span||1)
    && Number(left.slot)+Number(left.span||1)>Number(right.slot);
}

export function validateMeetingSelection(offerings, requiredMeetings){
  const meetings=new Set();
  for(const offering of offerings){
    const meeting=Number(offering.meeting_number);
    if(!Number.isInteger(meeting)||meeting<1||meeting>requiredMeetings||meetings.has(meeting))return false;
    meetings.add(meeting);
  }
  return meetings.size===requiredMeetings;
}
