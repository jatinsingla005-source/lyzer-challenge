export const databaseError = (error: unknown): { code?: string; constraint?: string } => {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return typeof cause === "object" && cause !== null ? cause : {};
};

/** What may be logged about an error. Its message can hold names or document text, so only the kind and the place are kept. */
export function kindOf(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const place = error.stack?.split("\n").find((line) => /^\s+at .*\bsrc\//.test(line))?.trim();
  return [error.name, databaseError(error).code, place].filter(Boolean).join(" ");
}
