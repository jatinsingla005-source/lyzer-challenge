export type Answer<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

const NO_ANSWER = { ok: false, code: "unreachable", message: "The server didn't answer. Check your connection and try again." } as const;

async function ask<T>(path: string, options?: RequestInit): Promise<Answer<T>> {
  try {
    const response = await fetch(`/api/${path}`, options);
    const body = (await response.json()) as T & { error?: { code: string; message: string } };
    return response.ok ? { ok: true, data: body } : { ok: false, ...body.error! };
  } catch {
    return NO_ANSWER;
  }
}

export const get = <T>(path: string) => ask<T>(path);

/** Sends a change to the server. What went wrong comes back in words people can read. */
export const post = <T>(path: string, body: unknown = {}) =>
  ask<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
