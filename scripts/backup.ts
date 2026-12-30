import { requireVariable } from "@/config/environment";
import { restoreBackup, writeBackup } from "@/server/backup/copy";
import { storageFromSettings } from "@/server/backup/storage";

/**
 *   npm run backup -- save <file>       copies the database in DATABASE_URL to a file
 *   npm run backup -- fetch <day> <file>  downloads the nightly backup of a day, such as 2026-12-30
 *   npm run backup -- restore <file>    fills the empty database in DATABASE_URL, and checks every audit record
 */
const [command, ...rest] = process.argv.slice(2);

if (command === "save" && rest[0]) {
  await writeBackup(requireVariable("DATABASE_URL"), rest[0]);
  console.log(`Saved ${rest[0]}.`);
} else if (command === "fetch" && /^\d{4}-\d{2}-\d{2}$/.test(rest[0] ?? "") && rest[1]) {
  const storage = storageFromSettings();
  if (!storage) throw new Error("Set the four BACKUP_S3 variables first.");
  await storage.get(`ledger-${rest[0]}.jsonl.gz`, rest[1]);
  console.log(`Saved ${rest[1]}.`);
} else if (command === "restore" && rest[0]) {
  const { takenAt, rows, workspaces, auditEvents, restarted } = await restoreBackup(rest[0], requireVariable("DATABASE_URL"));
  console.log(`Restored ${rows} rows as they were at ${takenAt}. All ${workspaces} workspaces have an intact audit record, ${auditEvents} events in total. ${restarted} files are being prepared again.`);
} else {
  throw new Error("Use: save <file>, fetch <day> <file>, or restore <file>.");
}
