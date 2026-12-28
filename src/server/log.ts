type Details = Readonly<Record<string, string | number | boolean | null>>;

/**
 * An error's message can repeat what a user or a connection string contained,
 * so logs carry only its type, its code and where it happened.
 */
export function describeError(error: unknown): Details {
  if (!(error instanceof Error)) return { errorType: typeof error };
  const code = "code" in error && typeof error.code === "string" ? error.code : null;
  const frames = error.stack?.split("\n").filter((line) => /^\s+at /.test(line)) ?? [];
  return { errorType: error.name, errorCode: code, errorAt: frames.slice(0, 3).join(" ").trim() };
}

function write(level: "info" | "error", message: string, details: Details): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, message, ...details });
  if (level === "error") console.error(line);
  else console.log(line);
}

export const log = {
  info: (message: string, details: Details = {}) => write("info", message, details),
  error: (message: string, error: unknown, details: Details = {}) =>
    write("error", message, { ...details, ...describeError(error) }),
};
