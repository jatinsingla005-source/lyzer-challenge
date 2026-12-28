import { daysBetween } from "../dates";
import { businessName } from "../facts";
import { fail, missing, pass, type Rule } from "./outcomes";

export const K01: Rule<"K01"> = (facts, { days }, { asOf, broker, otherSubmissions }) => {
  const names = facts.every("insured.name").map((name) => businessName(String(name)));
  if (names.length === 0) return missing("insured.name");
  const duplicate = otherSubmissions.some((other) => {
    const age = daysBetween(other.receivedOn, asOf);
    return other.brokerId !== broker?.id && age >= 0 && age <= days && names.includes(businessName(other.insuredName));
  });
  return duplicate ? fail("insured.name") : pass;
};

export const K02: Rule<"K02"> = (_facts, _settings, { broker }) => (broker?.authorised ? pass : fail("broker"));

/** Every name is checked, even one that is still contradicted. A listed name matches inside a longer one. */
export const K03: Rule<"K03"> = (facts, _settings, { sanctionedNames }) => {
  if (facts.every("insured.name").length === 0) return missing("insured.name");
  const listed = sanctionedNames.map((name) => ` ${businessName(name)} `);
  const matches = ["insured.name", "insured.owner"].filter((key) =>
    facts.every(key).some((name) => listed.some((entry) => ` ${businessName(String(name))} `.includes(entry))),
  );
  return matches.length > 0 ? fail(...matches) : pass;
};
