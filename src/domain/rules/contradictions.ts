import { addYears } from "../dates";
import { generalFields, type Claim } from "../facts";
import { fail, missing, pass, type Rule } from "./outcomes";
import { sumOfValues } from "./values";

export const X01: Rule<"X01"> = (facts) => {
  const stated = facts.number("values.total");
  const { total, unknown } = sumOfValues(facts);
  if (stated === undefined) return missing("values.total");
  if (unknown.length > 0) return missing(...unknown);
  if (stated !== total) return fail("values.total");
  const settled = facts.used.filter(facts.wasSettled);
  return settled.length > 0 ? { outcome: "settled", problems: settled } : pass;
};

export const X02: Rule<"X02"> = (facts, { years }, { asOf }) => {
  const stated = facts.number("application.claimCount");
  const historyDate = facts.text("history.date");
  const since = addYears(asOf, -years);
  const recent = (claims: Claim[]) => claims.filter(({ date }) => date === undefined || date >= since);
  const onApplication = recent(facts.claims("application"));
  const inHistory = recent(facts.claims("history"));

  if (facts.wasSettled("application.claims")) return { outcome: "settled", problems: ["application.claims"] };
  if (!historyDate) return missing("history.date");
  if (stated === undefined) return missing("application.claimCount");

  const signature = ({ date, amount }: Claim) => `${date} ${amount}`;
  const listed = onApplication.map(signature).sort();
  const actual = inHistory.map(signature).sort();
  const same = listed.length === actual.length && listed.every((claim, index) => claim === actual[index]);
  if (same && stated === actual.length) return pass;

  const unlisted = inHistory.filter((claim) => !listed.includes(signature(claim)));
  const unknown = onApplication.filter((claim) => !actual.includes(signature(claim)));
  return fail(
    "application.claimCount",
    ...unlisted.map(({ number }) => `history.claim.${number}.amount`),
    ...unknown.map(({ number }) => `application.claim.${number}.amount`),
  );
};

export const X03: Rule<"X03"> = (facts) => {
  if (facts.every("insured.name").length === 0) return missing("insured.name");
  if (facts.isContested("insured.name")) return fail("insured.name");
  return facts.wasSettled("insured.name") ? { outcome: "settled", problems: ["insured.name"] } : pass;
};

/** The name has its own rule (X03), and so do the claims (X02). */
export const X04: Rule<"X04"> = (facts) => {
  const compared = facts
    .keys()
    .filter((key) => (Object.hasOwn(generalFields, key) || key.startsWith("location.")) && key !== "insured.name");
  const contested = compared.filter((key) => {
    facts.every(key);
    return facts.isContested(key);
  });
  if (contested.length > 0) return fail(...contested);
  const settled = compared.filter(facts.wasSettled);
  return settled.length > 0 ? { outcome: "settled", problems: settled } : pass;
};

