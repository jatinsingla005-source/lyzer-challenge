import { expect, test } from "vitest";
import { findScenarios, findTestedIds } from "../../scripts/lib/scenarios";

const plan = `
| S01 | The same email arrives twice | The copy is ignored | R1 |
| S30 | The AI provider retires a model | Must pass the evals | Launch |
`;

test("reads scenarios from the plan's tables", () => {
  expect(findScenarios(plan)).toEqual([
    { id: "S01", situation: "The same email arrives twice", when: "R1" },
    { id: "S30", situation: "The AI provider retires a model", when: "Launch" },
  ]);
});

test("counts only IDs that start a test's name", () => {
  const source = `
    // S92 is mentioned here
    test("S91 the same email arrives twice", () => {});
    it.each([1])('S93 a reply', () => {});
    const note = "S94";
  `;
  expect([...findTestedIds(source)]).toEqual(["S91", "S93"]);
});
