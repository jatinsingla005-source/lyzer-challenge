import { createHash, createHmac } from "node:crypto";
import { openAsBlob } from "node:fs";
import { writeFile } from "node:fs/promises";
import type { VariableName } from "@/config/environment";

/** Where backups are kept, away from the database. */
export interface BackupStorage {
  put(name: string, file: string): Promise<void>;
  get(name: string, file: string): Promise<void>;
}

const NAMES = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_KEY_ID", "BACKUP_S3_SECRET"] as const satisfies readonly VariableName[];

/** Nothing when no storage is set up, as on a developer's computer. Half set up is a mistake, so it says so. */
export function storageFromSettings(source: NodeJS.ProcessEnv = process.env): BackupStorage | undefined {
  const missing = NAMES.filter((name) => !source[name]);
  if (missing.length === NAMES.length) return undefined;
  if (missing.length) throw new Error(`Backups need all four settings. Missing: ${missing.join(", ")}.`);
  const [endpoint, bucket, keyId, secret] = NAMES.map((name) => source[name]!) as [string, string, string, string];
  return s3Storage({ endpoint, bucket, keyId, secret });
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
/** The transfer is protected by HTTPS, and a backup has its own totals, so the body isn't hashed as well. */
const UNSIGNED = "UNSIGNED-PAYLOAD";

/** Any S3-compatible bucket. Two requests don't justify the AWS library, so they're signed here. */
export function s3Storage({ endpoint, bucket, keyId, secret }: { endpoint: string; bucket: string; keyId: string; secret: string }): BackupStorage {
  const base = new URL(endpoint);
  const region = /^s3[.-]([a-z0-9-]+)\.amazonaws\.com$/.exec(base.hostname)?.[1] ?? "auto";

  async function send(method: "GET" | "PUT", name: string, body?: Blob): Promise<Response> {
    const local = ["localhost", "127.0.0.1"].includes(base.hostname);
    const url = local ? new URL(`/${bucket}/${name}`, base) : new URL(`${base.protocol}//${bucket}.${base.host}/${name}`);
    const at = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
    const day = at.slice(0, 8);
    const scope = `${day}/${region}/s3/aws4_request`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const request = [method, url.pathname, "", `host:${url.host}`, `x-amz-content-sha256:${UNSIGNED}`, `x-amz-date:${at}`, "", signedHeaders, UNSIGNED].join("\n");
    const key = [day, region, "s3", "aws4_request"].reduce<string | Buffer>((last, part) => hmac(last, part), `AWS4${secret}`);
    const signature = hmac(key, ["AWS4-HMAC-SHA256", at, scope, sha256(request)].join("\n")).toString("hex");
    const response = await fetch(url, {
      method,
      headers: {
        "x-amz-content-sha256": UNSIGNED,
        "x-amz-date": at,
        Authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
      ...(body ? { body } : {}),
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!response.ok) throw new Error(`The backup storage answered ${response.status} to ${method} ${name}.`);
    return response;
  }

  return {
    put: async (name, file) => void (await send("PUT", name, await openAsBlob(file))),
    get: async (name, file) => writeFile(file, (await send("GET", name)).body!),
  };
}
