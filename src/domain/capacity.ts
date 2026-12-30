export const CAPACITY = { submissionsAMonth: 1_200, hoursAMonth: 160, shareOnNewSubmissions: 0.7 } as const;

/** People needed for new submissions, before pricing time and cover for absence. */
export const peopleNeeded = (minutesPerFile: number) =>
  Math.max(1, Math.ceil((CAPACITY.submissionsAMonth * minutesPerFile) / (CAPACITY.hoursAMonth * 60 * CAPACITY.shareOnNewSubmissions)));
