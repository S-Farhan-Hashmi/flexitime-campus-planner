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
