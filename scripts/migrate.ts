import { z } from "zod";
import { migrate } from "@/server/database/migrate";
import { log } from "@/server/log";

const url = z.url().safeParse(process.env.DATABASE_URL);

if (!url.success) {
  console.error("DATABASE_URL is missing or not valid, so the database wasn't changed.");
  process.exit(1);
}

try {
  await migrate(url.data);
  log.info("The database is up to date");
} catch (error) {
  log.error("The database couldn't be updated", error);
  process.exit(1);
}
