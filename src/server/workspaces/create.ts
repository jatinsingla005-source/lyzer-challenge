import { randomBytes } from "node:crypto";
import type { Role } from "@/domain/people";
import { DEFAULT_TIME_ZONE } from "@/domain/working-time";
import { recordEvent } from "@/server/audit";
import type { Database, Transaction } from "@/server/database/client";
import {
  brokers,
  earlierSubmissions,
  guidanceVersions,
  guideVersions,
  pastCases,
  users,
  workspaces,
} from "@/server/database/schema";
import { receiveEmail } from "@/server/files/inbox";
import { referenceData, type Sample, SAMPLES, sampleEmail } from "./reference-data";

export type Workspace = typeof workspaces.$inferSelect;

/** The six invented people in every demo workspace. Daniel's limit matches the referral rule. */
export const DEMO_PEOPLE: Record<Role, { name: string; authorityLimit?: number }> = {
  assistant: { name: "Maya Brooks" },
  underwriter: { name: "Daniel Reyes", authorityLimit: 25_000_000 },
  senior_underwriter: { name: "Ellen Park" },
  compliance_lead: { name: "Thomas Reed" },
  operations_head: { name: "Dana Whitfield" },
  chief_underwriting_officer: { name: "Victoria Lane" },
};

const newCode = () => randomBytes(6).toString("hex");
const emailFor = (name: string, code: string) => `${name.toLowerCase().replace(" ", ".")}+${code}@tarnfield.example.com`;

async function addReferenceData(tx: Transaction, workspaceId: string) {
  const data = referenceData();
  const now = new Date();
  const first = {
    workspaceId,
    version: 1,
    status: "published" as const,
    reason: "The version Tarnfield Ledger started with.",
    draftedAt: now,
    publishedAt: now,
  };
  await tx.insert(guideVersions).values({ ...first, content: data.guide });
  await tx.insert(guidanceVersions).values({ ...first, content: data.guidance });
  await tx.insert(brokers).values(data.brokers.map((broker) => ({ workspaceId, ...broker })));
  await tx.insert(earlierSubmissions).values(data.earlierSubmissions.map((earlier) => ({ workspaceId, ...earlier })));
  await tx.insert(pastCases).values(data.pastDecisions.map(({ id, ...past }) => ({ workspaceId, label: id, ...past })));
}

/** A private workspace with its own people, rules, past decisions and sample emails. */
export async function createWorkspace(
  db: Database,
  { kind = "demo", samples = SAMPLES }: { kind?: Workspace["kind"]; samples?: readonly Sample[] } = {},
): Promise<Workspace> {
  return db.transaction(async (tx) => {
    const code = newCode();
    const [workspace] = await tx.insert(workspaces).values({ code, kind, timeZone: DEFAULT_TIME_ZONE }).returning();
    const workspaceId = workspace!.id;
    await tx.insert(users).values(
      Object.entries(DEMO_PEOPLE).map(([role, { name, authorityLimit }]) => ({
        workspaceId,
        name,
        email: emailFor(name, code),
        emailVerified: true,
        role: role as Role,
        authorityLimit,
      })),
    );
    await addReferenceData(tx, workspaceId);
    await recordEvent(tx, { actor: { kind: "system", workspaceId }, event: "workspace.created", details: { kind } });
    for (const sample of samples) await receiveEmail(tx, workspaceId, sampleEmail(sample));
    return workspace!;
  });
}
