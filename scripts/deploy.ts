import { spawnSync } from "node:child_process";

/**
 * Checks this commit, then uploads it to Railway. It doesn't wait for CI,
 * so nothing is uploaded unless every check passes here.
 */
function run(command: string, ...args: string[]): void {
  console.log(`\n> ${command} ${args.join(" ")}`);
  const { status, error } = spawnSync(command, args, { stdio: "inherit" });
  if (error) console.error(`Couldn't run ${command}: ${error.message}`);
  if (status !== 0) process.exit(status || 1);
}

const git = (...args: string[]) => {
  const { status, stdout } = spawnSync("git", args, { encoding: "utf8" });
  if (status !== 0) {
    console.error("Couldn't read the git status, so nothing was uploaded.");
    process.exit(1);
  }
  return stdout.trim();
};

if (git("status", "--porcelain")) {
  console.error("Commit your changes first, so the live version always matches a commit.");
  process.exit(1);
}
const commit = git("rev-parse", "--short", "HEAD");

run("railway", "status");
run("npm", "run", "verify");
run("npm", "run", "secrets");

if (git("status", "--porcelain") || git("rev-parse", "--short", "HEAD") !== commit) {
  console.error("The code changed while the checks were running. Commit it and run this again.");
  process.exit(1);
}
for (const service of ["web", "worker"]) {
  run("railway", "up", "--ci", "--service", service, "--message", commit);
}
console.log(`\nBuilt ${commit} for web and worker. Check /api/health on the live link next.`);
