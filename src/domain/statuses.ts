export const STATUSES = [
  "received",
  "preparing",
  "needs_information",
  "waiting_for_broker",
  "ready_to_send",
  "with_underwriter",
  "with_senior",
  "compliance_hold",
  "failed",
  "decided",
  "closed",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_NAMES: Record<Status, string> = {
  received: "Received",
  preparing: "Preparing",
  needs_information: "Needs information",
  waiting_for_broker: "Waiting for broker",
  ready_to_send: "Ready to send",
  with_underwriter: "With underwriter",
  with_senior: "With senior underwriter",
  compliance_hold: "With compliance",
  failed: "Preparation failed",
  decided: "Decided",
  closed: "Closed",
};

/** Every way a file can move. Anything not listed here is refused. */
const MOVES = {
  start_preparing: { from: ["received"], to: "preparing" },
  gaps_found: { from: ["preparing"], to: "needs_information" },
  file_complete: { from: ["preparing"], to: "ready_to_send" },
  sanctions_match: { from: ["preparing"], to: "compliance_hold" },
  preparation_failed: { from: ["preparing"], to: "failed" },
  retry: { from: ["failed"], to: "preparing" },
  prepare_by_hand: { from: ["failed"], to: "needs_information" },
  send_query: { from: ["needs_information"], to: "waiting_for_broker" },
  /** A correction, a settled contradiction or a phone note. A broker who phones back has replied. */
  facts_changed: { from: ["needs_information", "waiting_for_broker", "ready_to_send"], to: "preparing" },
  broker_replied: {
    from: ["needs_information", "waiting_for_broker", "ready_to_send", "with_underwriter", "with_senior"],
    to: "preparing",
  },
  send_to_underwriter: { from: ["ready_to_send"], to: "with_underwriter" },
  refer: { from: ["with_underwriter"], to: "with_senior" },
  decide: { from: ["with_underwriter", "with_senior"], to: "decided" },
  ask_for_more: { from: ["with_underwriter", "with_senior"], to: "needs_information" },
  reopen_with_underwriter: { from: ["decided"], to: "with_underwriter" },
  reopen_with_senior: { from: ["decided"], to: "with_senior" },
  clear_match: { from: ["compliance_hold"], to: "ready_to_send" },
  confirm_match: { from: ["compliance_hold"], to: "closed" },
  close: {
    from: [
      "preparing",
      "needs_information",
      "waiting_for_broker",
      "ready_to_send",
      "with_underwriter",
      "with_senior",
      "failed",
    ],
    to: "closed",
  },
  broker_returned: { from: ["closed"], to: "preparing" },
} as const satisfies Record<string, { from: readonly Status[]; to: Status }>;

export type Move = keyof typeof MOVES;
export const MOVE_NAMES = Object.keys(MOVES) as Move[];

/** Where the move leads, or undefined when it isn't allowed from this status. */
export function nextStatus(from: Status, move: Move): Status | undefined {
  const { from: allowed, to }: { from: readonly Status[]; to: Status } = MOVES[move];
  return allowed.includes(from) ? to : undefined;
}

export const FINISHED: readonly Status[] = ["decided", "closed"];
