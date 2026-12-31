import { describe, expect, it } from "vitest";
import { type EvidenceFile, evidenceOf } from "@/domain/evidence";

const file: EvidenceFile = {
  documents: [{ number: 1, name: "application.pdf" }, { number: 2, name: "claims.pdf" }],
  facts: [
    { key: "locations.1.roofYear", values: [{ value: 1998, sources: ["D1-P2-L4"] }] },
    { key: "locations.1.yearBuilt", values: [{ value: 1961, sources: ["D1-P1-L3"] }], accepted: { value: 1962, sources: ["E1-L2"] } },
  ],
  rules: [{ ruleId: "J01", title: "Old building", explanation: "Built or updated in the last 25 years." }],
  similarCases: [{ label: "P1", insuredName: "Alder Tools", reason: "Good repairs." }],
};

describe("what stands behind a statement", () => {
  it("puts lines of the same document together and names the page only when there is one", () => {
    expect(evidenceOf(file, ["D1-P2-L4", "D1-P2-L5", "D2-P1-L1", "D2-P3-L1"]).documents).toEqual([
      { source: "D1", label: "application.pdf, page 2", cited: ["D1-P2-L4", "D1-P2-L5"] },
      { source: "D2", label: "claims.pdf", cited: ["D2-P1-L1", "D2-P3-L1"] },
    ]);
  });

  it("follows a fact to the lines it came from, and to the answer that settled it", () => {
    expect(evidenceOf(file, ["locations.1.roofYear"]).documents[0]).toMatchObject({ source: "D1", cited: ["D1-P2-L4"] });
    expect(evidenceOf(file, ["locations.1.yearBuilt"]).documents).toEqual([{ source: "E1", label: "Email from the broker", cited: ["E1-L2"] }]);
  });

  it("explains a check and a past case in words", () => {
    expect(evidenceOf(file, ["J01", "P1"])).toEqual({
      documents: [],
      others: [
        { title: "Check: Old building", text: "Built or updated in the last 25 years." },
        { title: "Past case: Alder Tools", text: "Good repairs." },
      ],
    });
  });

  it("says when a person entered it, once, and names a phone note", () => {
    const { documents, others } = evidenceOf(file, ["person:a", "person:b", "N1-L1"]);
    expect(others).toEqual([{ title: "Entered by us", text: "Someone on the team entered this. History shows who, and why." }]);
    expect(documents[0]!.label).toBe("Phone note");
  });

  it("gives nothing for a source it can't find", () => {
    expect(evidenceOf(file, ["locations.9.use", "Z9"])).toEqual({ documents: [], others: [] });
  });
});
