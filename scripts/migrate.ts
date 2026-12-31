import { requireVariable } from "@/config/environment";
import { migrateDatabase } from "@/server/database/migrate";

migrateDatabase(requireVariable("DATABASE_URL")).then(
  () => console.log("Database is up to date."),
  (error: unknown) => {
    console.error("Migration failed:", error instanceof Error ? error.message : "unknown error");
    process.exit(1);
  },
);
