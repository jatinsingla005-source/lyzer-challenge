export interface Scenario {
  id: string;
  situation: string;
  when: string;
}

/** Reads the scenario tables in section 15 of BUILD_PLAN.md. */
export function findScenarios(plan: string): Scenario[] {
  return [...plan.matchAll(/^\| (S\d+) \| (.+?) \| .+ \| (R1|Launch) \|$/gm)].map(
    ([, id = "", situation = "", when = ""]) => ({ id, situation, when }),
  );
}

/** Finds the scenario IDs that start a test's name, such as test("S01 the same email arrives twice"). */
export function findTestedIds(source: string): Set<string> {
  const names = source.matchAll(/\b(?:test|it)(?:\.\w+(?:\([^)]*\))?)*\(\s*["'`](S\d+)\b/g);
  return new Set([...names].map(([, id = ""]) => id));
}
