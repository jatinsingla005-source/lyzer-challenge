import type { Group } from "@/domain/grouping";
import { STATUS_NAMES, type Status } from "@/domain/statuses";
import { Badge, type Tone } from "./ui/badge";

const TONES: Record<Status, Tone> = {
  received: "neutral",
  preparing: "info",
  needs_information: "warn",
  waiting_for_broker: "neutral",
  ready_to_send: "good",
  with_underwriter: "info",
  with_senior: "info",
  compliance_hold: "warn",
  failed: "bad",
  decided: "good",
  closed: "neutral",
};

const GROUPS: Record<Group, { name: string; tone: Tone }> = {
  likely_decline: { name: "Likely decline", tone: "bad" },
  needs_referral: { name: "Needs referral", tone: "info" },
  needs_judgment: { name: "Needs judgment", tone: "warn" },
  strong_fit: { name: "Strong fit", tone: "good" },
};

export const StatusBadge = ({ status }: { status: Status }) => <Badge tone={TONES[status]}>{STATUS_NAMES[status]}</Badge>;
export const GroupBadge = ({ group }: { group: Group }) => <Badge tone={GROUPS[group].tone}>{GROUPS[group].name}</Badge>;
