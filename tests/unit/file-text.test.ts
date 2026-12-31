import { describe, expect, it } from "vitest";
import { factSections } from "@/domain/fact-list";
import { openFacts, type Fact } from "@/domain/facts";
import { gapsIn } from "@/domain/gaps";
import { factLabel, showValue } from "@/domain/labels";
import { draftDecision } from "@/domain/letters";
import { mergeFacts, type SavedFact } from "@/domain/merging";
import { questionsFor } from "@/domain/query";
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

describe("the new report facts on the page", () => {
  it("come in reading order: the business, its locations, the terms, past policies, then claims", () => {
    const facts = factsWith({
      "history.claims.1.description": "A pipe burst.", "policies.2.start": "2025-02-05", "policies.1.premium": 52_300, "policies.1.start": "2026-02-05",
      "terms.deductible": 10_000, "premium.target": "about $48,000", "risk.flammables": "yes", "insured.startedYear": 1958,
    });
    const sections = factSections(facts);
    expect(sections.map(({ title }) => title)).toEqual([
      "The business", "Location 1", "Location 2", "Terms wanted", "Past policy 1", "Past policy 2", "Claims summary", "Claim 1",
    ]);
    expect(sections.find(({ title }) => title === "Past policy 1")!.lines.map(({ label, value }) => `${label}: ${value}`)).toEqual(["Starts: February 5, 2026", "Premium: $52,300"]);
    expect(sections.find(({ title }) => title === "Terms wanted")!.lines.map(({ label, value }) => `${label}: ${value}`)).toEqual(["Target premium: about $48,000", "Deductible: $10,000"]);
  });

  it.each([
    ["risk.catastrophe", "no", "Flood or earthquake zone", "No"],
    ["insured.startedYear", 1958, "In business since", "1958"],
    ["policies.2.premium", 41_800, "Premium, policy 2", "$41,800"],
    ["locations.1.roofYear", "Original", "Roof replaced, location 1", "Original"],
    ["history.claims.1.location", 2, "Location, claim 1", "2"],
  ])("%s is called and shown in plain words", (key, value, label, shown) => {
    expect(factLabel(key)).toBe(label);
    expect(showValue(key, value)).toBe(shown);
  });
});

it("still asks for all of a location's details in one line when every one is missing", () => {
  const missing = factsWith().filter(({ key }) => !key.startsWith("locations.2.")).concat({ key: "locations.2.alarms", values: [{ value: "Local bell", sources: ["D1-P2-L9"] }] });
  const items = questionsFor({ facts: missing, questions: runRules(missing, context), documents: [], historyYears: 5, asOf: "2026-12-28" });
  expect(items.find((item) => item.includes("location 2"))).toMatch(/^All the details for location 2: the address, the state, .* and the contents value\.$/);
});
