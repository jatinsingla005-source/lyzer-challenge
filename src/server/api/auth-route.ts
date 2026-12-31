import { auth } from "@/server/auth";
import { Problem, type ProblemCode } from "@/server/problems";
import { problemResponse, requireSameOrigin } from "./route";

const CODES: Record<number, ProblemCode> = { 400: "invalid", 401: "signed_out", 403: "refused", 409: "conflict", 429: "too_many" };

/**
 * Passes a request to Better Auth. Only the addresses in use have a route, so none of its other
 * features, such as changing a name, can be reached.
 */
export async function authRoute(request: Request): Promise<Response> {
  try {
    requireSameOrigin(request);
    const response = await auth().handler(request);
    if (response.ok) return response;
    const code = CODES[response.status];
    if (!code) throw new Error("Sign-in failed.");
    const { message } = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Problem(code, code === "invalid" || !message ? "This request can't be read." : message);
  } catch (error) {
    return problemResponse(error);
  }
}
