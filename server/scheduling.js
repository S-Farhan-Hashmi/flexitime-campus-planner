export function slotsOverlap(left,right){
  return Number(left.weekday)===Number(right.weekday)
    && Number(left.slot)<Number(right.slot)+Number(right.span||1)
    && Number(left.slot)+Number(left.span||1)>Number(right.slot);
}
