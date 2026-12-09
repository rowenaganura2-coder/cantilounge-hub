import type { RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "../src/integrations/mysql/db.server";
import { hashPin } from "../src/integrations/mysql/auth.server";

type SeedRole = "BARISTA" | "KITCHEN" | "CASHIER";
type StaffSeed = {
  staffCode: string;
  fullName: string;
  role: SeedRole;
  hourlyRate: number;
};
type ExistingRow = { id: string } & RowDataPacket;

const staffSeeds: StaffSeed[] = [
  { staffCode: "BAR01", fullName: "Anamie Mollaneda", role: "BARISTA", hourlyRate: 75 },
  { staffCode: "KIT01", fullName: "Patrick Arjona", role: "KITCHEN", hourlyRate: 75 },
  { staffCode: "CSH01", fullName: "Christian Medalla", role: "CASHIER", hourlyRate: 75 },
  { staffCode: "BAR02", fullName: "Elesio Soriano", role: "BARISTA", hourlyRate: 75 },
];

async function main() {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required; refusing to seed a local or fallback database.");
  }
  const parsedUrl = new URL(databaseUrl);
  const cloudSqlInstanceConnectionName = process.env["CLOUD_SQL_INSTANCE_CONNECTION_NAME"]?.trim();
  if (
    !parsedUrl.hostname.toLowerCase().endsWith("tidbcloud.com") &&
    !cloudSqlInstanceConnectionName
  ) {
    throw new Error(
      "This seed script only runs against TiDB Cloud or a configured Cloud SQL instance.",
    );
  }

  const pin = process.env["SEED_STAFF_PIN"] ?? "1234";
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error("SEED_STAFF_PIN must be 4–6 digits.");
  }

  const pool = getPool();
  try {
    const [admins] = await pool.execute<ExistingRow[]>(
      "SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.is_active = 1 AND r.role IN ('OWNER', 'ADMIN') LIMIT 1",
    );
    if (admins.length === 0) {
      throw new Error("An active OWNER or ADMIN account must exist before seeding staff.");
    }

    for (const staff of staffSeeds) {
      const passwordHash = await hashPin(pin);
      const result = await withTransaction(async (connection) => {
        const [existing] = await connection.execute<ExistingRow[]>(
          "SELECT id FROM users WHERE staff_code = ? LIMIT 1 FOR UPDATE",
          [staff.staffCode],
        );
        if (existing.length > 0) return "skipped";

        const userId = crypto.randomUUID();
        await connection.execute(
          "INSERT INTO users (id, staff_code, full_name, password_hash, role, hourly_rate, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)",
          [userId, staff.staffCode, staff.fullName, passwordHash, staff.role, staff.hourlyRate],
        );
        await connection.execute("INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)", [
          crypto.randomUUID(),
          userId,
          staff.role,
        ]);
        return "created";
      });

      console.log(`${result}: ${staff.staffCode} — ${staff.fullName} (${staff.role})`);
    }

    console.log("Staff seed complete. Demo PIN for newly created accounts: 1234 by default.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Staff seed failed:", error);
  process.exitCode = 1;
});
