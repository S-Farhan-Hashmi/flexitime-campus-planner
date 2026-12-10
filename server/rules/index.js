export function attendanceInfo({ held, present }, minimum = 75) {
  const pct = held > 0 ? present / held * 100 : 100;
  return { percentage: Math.round(pct * 100) / 100, canMiss: Math.max(0, Math.floor((present - minimum * held / 100) / (minimum / 100))) };
}

export function countMajorOnDay(deadlines, date, omitId = null) {
  return deadlines.filter(item => item.id !== omitId && item.weight === 'major' && item.dueAt.toISOString().slice(0, 10) === date).length;
}

export function validateSwapWindow(classStartsAt, now, windowHours) {
  const hoursRemaining = (new Date(classStartsAt).getTime() - new Date(now).getTime()) / 3_600_000;
  return { ok: Number.isFinite(hoursRemaining) && hoursRemaining >= windowHours, hoursRemaining };
}

export function evaluateSwapTarget(classes, { weekday, slot, span = 1, maxConsecutive = 3 }) {
  const occupied = new Set();
  for (const item of classes) {
    if (item.weekday !== weekday) continue;
    for (let n = item.slot; n < item.slot + (item.span || 1); n++) occupied.add(n);
  }
  const targetSlots = Array.from({ length: span }, (_, i) => slot + i);
  if (targetSlots.some(n => occupied.has(n))) return { ok: false, reason: 'Your schedule already has a class in that slot.' };
  for (const n of targetSlots) occupied.add(n);
  let longest = 0, run = 0;
  for (let n = 0; n < 8; n++) { run = occupied.has(n) ? run + 1 : 0; longest = Math.max(longest, run); }
  if (longest > maxConsecutive) return { ok: false, reason: `That move would create ${longest} consecutive classes (limit ${maxConsecutive}).` };
  return { ok: true };
}
