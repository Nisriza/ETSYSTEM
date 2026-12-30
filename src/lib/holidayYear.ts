/** Today's date in Malaysia as YYYY-MM-DD. The live server's own clock is UTC. */
export function malaysiaToday(now = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * The year whose holidays are shown and synced. It changes by itself every
 * year, one month early: from 1 December it is already the next year, so
 * people can plan for January.
 */
export function holidayYear(now = new Date()): number {
  const [year, month] = malaysiaToday(now).split('-').map(Number);
  return month === 12 ? year + 1 : year;
}
