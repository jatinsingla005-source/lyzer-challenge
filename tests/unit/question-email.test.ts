import { expect, it } from "vitest";
import { draftQuestion } from "@/domain/letters";

const details = { contact: "Paula Hart", insured: "Lakefront Storage", signedBy: "Maya Brooks" };

it("asks the underwriter's question first, then for the smaller details that are missing", () => {
  const { text } = draftQuestion(" When was the roof last inspected? ", details, ["The deductible the client wants.", "The year the roof was last replaced."]);
  expect(text).toMatch(/When was the roof last inspected\?\n\n.*also.*\n\n1\. The deductible the client wants\.\n2\. The year the roof was last replaced\./s);
});

it("asks only the question when nothing else is missing", () => {
  expect(draftQuestion("When was the roof last inspected?", details).text).not.toContain("also");
  expect(draftQuestion("When was the roof last inspected?", details, [])).toEqual(draftQuestion("When was the roof last inspected?", details));
});
