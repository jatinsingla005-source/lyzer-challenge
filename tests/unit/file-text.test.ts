import { describe, expect, it } from "vitest";
import { factSections } from "@/domain/fact-list";
import { openFacts, type Fact } from "@/domain/facts";
import { gapsIn } from "@/domain/gaps";
import { draftDecision } from "@/domain/letters";
import { mergeFacts, type SavedFact } from "@/domain/merging";
import { describeEvent } from "@/domain/record";
import { runRules } from "@/domain/rules";
import { context, factsWith } from "../support/facts";

const gaps = (facts: Fact[]) => gapsIn({ facts, rules: runRules(facts, context), documents: [], asOf: "2026-12-28" });

describe("what's missing", () => {
  it("names the location by its town", () => {
    const facts = factsWith({ "locations.2.address": "2210 Copley Rd, Akron, OH 44320", "locations.2.yearBuilt": null });
    expect(gaps(facts)).toEqual([{ kind: "missing", text: "Year built is missing for Akron.", keys: ["locations.2.yearBuilt"] }]);
  });

  it("offers both values when documents disagree, and only a new value when a total doesn't add up", () => {
    const [disagree] = gaps(factsWith({ "locations.1.yearBuilt": [1998, 2004] }));
    expect(disagree!.choices!.map(({ value }) => value)).toEqual([1998, 2004]);
    const [total] = gaps(factsWith({ "values.statedTotal": 9_000_000 }));
    expect(total).toMatchObject({ kind: "disagree", keys: ["values.statedTotal"] });
    expect(total!.choices).toBeUndefined();
    expect(total!.text).toContain("$9,000,000");
  });

  it("says nothing about a complete file", () => expect(gaps(factsWith())).toEqual([]));
});

it("S34 puts conditions in the email to the broker, and never cover or a price", () => {
  const details = { contact: "Tom Averill", insured: "Orrin Cold Storage", signedBy: "Daniel Reyes" };
  const { text } = draftDecision("quote", "a new valve set", details);
  expect(text).toContain("a new valve set");
  expect(text).toContain("doesn't start any cover");
  expect(text).not.toContain("$");
  expect(draftDecision("quote", null, details).text).not.toContain("depends on");
});

describe("a new reading and an earlier choice", () => {
  const values = [{ value: 1998, sources: ["D1-P1-L1"] }, { value: 2004, sources: ["D2-P1-L1"] }];
  const chosen: SavedFact = { key: "locations.1.yearBuilt", values, accepted: values[1]!, status: "verified", correctedBy: null, reason: null };
  const { key } = chosen;

  it("keeps a person's choice when nothing new was said", () => {
    expect(mergeFacts([chosen], [{ key, values }], () => true)).toEqual([chosen]);
  });

  it("opens it again when the broker gives a value nobody had seen", () => {
    const [fact] = mergeFacts([chosen], [{ key, values: [...values, { value: 1987, sources: ["E2-L3"] }] }], () => true);
    expect(fact!.accepted).toBeNull();
    expect(openFacts([{ key, values: fact!.values }]).disputed(key)).toBe(true);
    expect(fact!.values.map(({ value }) => value)).toEqual([1998, 2004, 1987]);
  });

  it("drops an old reading that is no longer in the documents, but not one a person entered", () => {
    const entered: SavedFact = { ...chosen, key: "cover.start", correctedBy: "someone" };
    expect(mergeFacts([chosen, entered], [], () => false)).toEqual([entered]);
  });
});

it("shows both values of a disputed fact, and never picks one", () => {
  const line = factSections(factsWith({ "locations.1.yearBuilt": [1998, 2004] })).flatMap(({ lines }) => lines).find(({ key }) => key === "locations.1.yearBuilt")!;
  expect(line).toMatchObject({ state: "disputed", raw: null, sources: [] });
  expect(line.others.map(({ value }) => value)).toEqual(["1998", "2004"]);
});

it("puts the reason beside an event in the record", () => {
  expect(describeEvent("decision.recorded", { decision: "decline" }).title).toBe("Declined it");
  expect(describeEvent("decision.recorded", { decision: "quote" }).title).toBe("Decided to quote");
  expect(describeEvent("file.closed", { reason: "Withdrawn" })).toEqual({ title: "Closed the file", note: "Withdrawn" });
});
