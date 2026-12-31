/** Reads "$25,000,000" or "25000000". Anything else, including zero and negatives, is null. */
export const dollarsFrom = (text: string) => wholeNumberFrom(text.trim().replace(/^\$\s*/, ""));

export function wholeNumberFrom(text: string): number | null {
  const typed = text.trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(typed)) return null;
  const value = Number(typed.replaceAll(",", ""));
  return value > 0 && Number.isSafeInteger(value) ? value : null;
}
