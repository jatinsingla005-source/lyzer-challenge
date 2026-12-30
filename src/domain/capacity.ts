export const CAPACITY = { submissionsAMonth: 1_200, hoursAMonth: 160, shareOnNewSubmissions: 0.7 } as const;

/** People needed for new submissions, before pricing time and cover for absence. */
export const peopleNeeded = (minutesPerFile: number) =>
  Math.max(1, Math.ceil((CAPACITY.submissionsAMonth * minutesPerFile) / (CAPACITY.hoursAMonth * 60 * CAPACITY.shareOnNewSubmissions)));

const TIMES = [10, 20, 30, 45];
/** A shorter time comes from clicking through samples, and says nothing about real files. */
const SHORTEST_REAL_TIME = 5;

export interface CapacityRow {
  minutes: number;
  people: number;
  measured: boolean;
}

/** People needed at a few example times, and at the measured one if it's long enough to plan with. */
export function capacityRows(measuredMinutes: number | null): CapacityRow[] {
  const measured = measuredMinutes !== null && measuredMinutes >= SHORTEST_REAL_TIME ? Math.round(measuredMinutes) : null;
  return [...new Set([...TIMES, ...(measured === null ? [] : [measured])])]
    .sort((a, b) => a - b)
    .map((minutes) => ({ minutes, people: peopleNeeded(minutes), measured: minutes === measured }));
}
