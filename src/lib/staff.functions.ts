import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMysqlAuth } from "@/integrations/mysql/auth-middleware";
import { ROLES } from "./staff-auth";

const staffInput = z.object({
  fullName: z.string().trim().min(2).max(80),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4–6 digits"),
  hourlyRate: z.number().min(0).max(100000),
  isActive: z.boolean().default(true),
  roles: z
    .array(z.enum(ROLES))
    .min(1)
    .max(ROLES.length)
    .refine(
      (roles) => new Set(roles).size === roles.length,
      "Each role can only be selected once.",
    ),
});

type CountRow = { total: number } & import("mysql2/promise").RowDataPacket;
type StaffRow = {
  id: string;
  full_name: string;
  is_active: number;
  archived_at: Date | null;
  archived_was_active: number | null;
} & import("mysql2/promise").RowDataPacket;
type AdminRow = { id: string } & import("mysql2/promise").RowDataPacket;
type RoleRow = { role: (typeof ROLES)[number] } & import("mysql2/promise").RowDataPacket;
const staffSignupInput = z.object({
  fullName: z.string().trim().min(2).max(80),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4–6 digits"),
});

function requireAdmin(roles: (typeof ROLES)[number][]) {
  if (!roles.some((role) => role === "OWNER" || role === "ADMIN")) throw new Error("Forbidden");
}

async function writeAudit(
  connection: import("mysql2/promise").PoolConnection,
  actorId: string | null,
  actorRole: string,
  action: string,
  userId: string,
  label: string,
  oldValue: unknown,
  newValue: unknown,
) {
  const { sqlValue } = await import("@/integrations/mysql/db.server");
  await connection.execute(
    "INSERT INTO audit_logs (id, actor_user_id, actor_role, action_type, entity_type, entity_id, entity_label, old_value, new_value) VALUES (UUID(), ?, ?, ?, 'STAFF', ?, ?, ?, ?)",
    [actorId, actorRole, action, userId, label, sqlValue(oldValue), sqlValue(newValue)],
  );
}

async function requireAnotherActiveAdmin(
  connection: import("mysql2/promise").PoolConnection,
  excludedUserId: string,
) {
  const [rows] = await connection.execute<
    ({ id: string } & import("mysql2/promise").RowDataPacket)[]
  >(
    "SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.is_active = TRUE AND r.role IN ('OWNER', 'ADMIN') AND u.id <> ? LIMIT 1 FOR UPDATE",
    [excludedUserId],
  );
  if (!rows[0]) {
    throw new Error("The last active admin account cannot be deactivated or demoted.");
  }
}

async function createStaffAccount(
  input: z.infer<typeof staffInput>,
  actor?: { id: string; role: string },
) {
  const id = crypto.randomUUID();
  const internalStaffCode = id.replace(/-/g, "").slice(0, 16);
  const { withTransaction } = await import("@/integrations/mysql/db.server");
  const { hashPin } = await import("@/integrations/mysql/auth.server");
  const passwordHash = await hashPin(input.pin);
  await withTransaction(async (connection) => {
    await connection.execute(
      "INSERT INTO users (id, staff_code, full_name, password_hash, role, hourly_rate, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        id,
        internalStaffCode,
        input.fullName,
        passwordHash,
        input.roles[0] ?? "CASHIER",
        input.hourlyRate,
        input.isActive,
      ],
    );
    for (const role of input.roles) {
      await connection.execute("INSERT INTO user_roles (id, user_id, role) VALUES (UUID(), ?, ?)", [
        id,
        role,
      ]);
    }
    await writeAudit(
      connection,
      actor?.id ?? id,
      actor?.role ?? "SYSTEM",
      actor ? "STAFF_CREATED" : "STAFF_BOOTSTRAPPED",
      id,
      input.fullName,
      null,
      { roles: input.roles, isActive: input.isActive },
    );
  });
  return { id };
}

export const bootstrapOwner = createServerFn({ method: "POST" })
  .validator((input) => staffInput.omit({ roles: true, isActive: true }).parse(input))
  .handler(async ({ data }) => {
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const [count] = await queryRows<CountRow>("SELECT COUNT(*) AS total FROM users");
    if (Number(count?.total ?? 0) > 0) {
      throw new Error("Owner setup is disabled because staff accounts already exist.");
    }
    return createStaffAccount({ ...data, roles: ["OWNER"], isActive: true });
  });

export const registerStaff = createServerFn({ method: "POST" })
  .validator((input) => staffSignupInput.parse(input))
  .handler(async ({ data }) => {
    const id = crypto.randomUUID();
    const staffCode = id.replace(/-/g, "").slice(0, 16);
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    const { hashPin } = await import("@/integrations/mysql/auth.server");
    const passwordHash = await hashPin(data.pin);

    await withTransaction(async (connection) => {
      const [admins] = await connection.execute<AdminRow[]>(
        "SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.is_active = TRUE AND r.role IN ('OWNER', 'ADMIN') LIMIT 1",
      );
      if (admins.length === 0) {
        throw new Error("Staff signup is unavailable until an active OWNER or ADMIN account exists.");
      }

      await connection.execute(
        "INSERT INTO users (id, staff_code, full_name, password_hash, role, hourly_rate, is_active) VALUES (?, ?, ?, ?, 'CASHIER', 0, 0)",
        [id, staffCode, data.fullName, passwordHash],
      );
      await connection.execute("INSERT INTO user_roles (id, user_id, role) VALUES (UUID(), ?, 'CASHIER')", [
        id,
      ]);
      await writeAudit(
        connection,
        null,
        "SYSTEM",
        "STAFF_SIGNUP_PENDING",
        id,
        data.fullName,
        null,
        { roles: ["CASHIER"], isActive: false },
      );
    });

    return { ok: true };
  });

export const createStaff = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => staffInput.parse(input))
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    return createStaffAccount(data, {
      id: context.userId,
      role: context.roles[0] ?? "SYSTEM",
    });
  });

export const updateStaffRoles = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) =>
    z
      .object({
        userId: z.string().uuid(),
        roles: z
          .array(z.enum(ROLES))
          .min(1)
          .max(ROLES.length)
          .refine(
            (roles) => new Set(roles).size === roles.length,
            "Each role can only be selected once.",
          ),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    await withTransaction(async (connection) => {
      const [staffRows] = await connection.execute<StaffRow[]>(
        "SELECT id, full_name, is_active, archived_at, archived_was_active FROM users WHERE id = ? FOR UPDATE",
        [data.userId],
      );
      const staff = staffRows[0];
      if (!staff) throw new Error("Staff account not found.");
      if (staff.archived_at) throw new Error("Restore this staff account before changing roles.");
      const [roleRows] = await connection.execute<RoleRow[]>(
        "SELECT role FROM user_roles WHERE user_id = ? FOR UPDATE",
        [data.userId],
      );
      const oldRoles = roleRows.map((row) => row.role);
      if (
        context.userId === data.userId &&
        oldRoles.some((role) => role === "OWNER" || role === "ADMIN") &&
        oldRoles.some(
          (role) => (role === "OWNER" || role === "ADMIN") && !data.roles.includes(role),
        )
      ) {
        throw new Error("You cannot remove your own OWNER or ADMIN role.");
      }
      const wasPrivileged = oldRoles.some((role) => role === "OWNER" || role === "ADMIN");
      const staysPrivileged = data.roles.some((role) => role === "OWNER" || role === "ADMIN");
      if (staff.is_active && wasPrivileged && !staysPrivileged) {
        await requireAnotherActiveAdmin(connection, data.userId);
      }
      await connection.execute("DELETE FROM user_roles WHERE user_id = ?", [data.userId]);
      for (const role of data.roles) {
        await connection.execute(
          "INSERT INTO user_roles (id, user_id, role) VALUES (UUID(), ?, ?)",
          [data.userId, role],
        );
      }
      await connection.execute("UPDATE users SET role = ? WHERE id = ?", [
        data.roles[0] ?? "CASHIER",
        data.userId,
      ]);
      await writeAudit(
        connection,
        context.userId,
        context.roles[0] ?? "SYSTEM",
        "STAFF_ROLES_UPDATED",
        data.userId,
        staff.full_name,
        oldRoles,
        data.roles,
      );
    });
    return { ok: true };
  });

export const setStaffActive = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ userId: z.string().uuid(), isActive: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    await withTransaction(async (connection) => {
      const [staffRows] = await connection.execute<StaffRow[]>(
        "SELECT id, full_name, is_active, archived_at, archived_was_active FROM users WHERE id = ? FOR UPDATE",
        [data.userId],
      );
      const staff = staffRows[0];
      if (!staff) throw new Error("Staff account not found.");
      if (staff.archived_at) throw new Error("Restore this staff account before changing its status.");
      const [roleRows] = await connection.execute<RoleRow[]>(
        "SELECT role FROM user_roles WHERE user_id = ? FOR UPDATE",
        [data.userId],
      );
      const isPrivileged = roleRows.some((row) => row.role === "OWNER" || row.role === "ADMIN");
      if (staff.is_active && isPrivileged && !data.isActive) {
        await requireAnotherActiveAdmin(connection, data.userId);
      }
      await connection.execute("UPDATE users SET is_active = ? WHERE id = ?", [
        data.isActive,
        data.userId,
      ]);
      await writeAudit(
        connection,
        context.userId,
        context.roles[0] ?? "SYSTEM",
        data.isActive ? "STAFF_ACTIVATED" : "STAFF_DEACTIVATED",
        data.userId,
        staff.full_name,
        { isActive: Boolean(staff.is_active) },
        { isActive: data.isActive },
      );
    });
    return { ok: true };
  });

export const archiveStaff = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    if (context.userId === data.userId) {
      throw new Error("You cannot delete your own staff account.");
    }
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    await withTransaction(async (connection) => {
      const [staffRows] = await connection.execute<StaffRow[]>(
        "SELECT id, full_name, is_active, archived_at, archived_was_active FROM users WHERE id = ? FOR UPDATE",
        [data.userId],
      );
      const staff = staffRows[0];
      if (!staff) throw new Error("Staff account not found.");
      if (staff.archived_at) throw new Error("Staff account is already deleted.");
      const [roleRows] = await connection.execute<RoleRow[]>(
        "SELECT role FROM user_roles WHERE user_id = ? FOR UPDATE",
        [data.userId],
      );
      const isPrivileged = roleRows.some((row) => row.role === "OWNER" || row.role === "ADMIN");
      if (staff.is_active && isPrivileged) {
        await requireAnotherActiveAdmin(connection, data.userId);
      }
      const [activeShifts] = await connection.execute<
        ({ id: string } & import("mysql2/promise").RowDataPacket)[]
      >(
        "SELECT id FROM attendance_logs WHERE user_id = ? AND clock_out IS NULL LIMIT 1 FOR UPDATE",
        [data.userId],
      );
      if (activeShifts[0]) {
        throw new Error("Clock this staff member out before deleting their account.");
      }
      await connection.execute(
        "UPDATE users SET archived_was_active = is_active, is_active = FALSE, archived_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
        [data.userId],
      );
      await writeAudit(
        connection,
        context.userId,
        context.roles[0] ?? "SYSTEM",
        "STAFF_ARCHIVED",
        data.userId,
        staff.full_name,
        { isActive: Boolean(staff.is_active), archived: false },
        { isActive: false, archived: true },
      );
    });
    return { ok: true };
  });

export const restoreArchivedStaff = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    await withTransaction(async (connection) => {
      const [staffRows] = await connection.execute<StaffRow[]>(
        "SELECT id, full_name, is_active, archived_at, archived_was_active FROM users WHERE id = ? FOR UPDATE",
        [data.userId],
      );
      const staff = staffRows[0];
      if (!staff) throw new Error("Staff account not found.");
      if (!staff.archived_at) throw new Error("Staff account is not deleted.");
      await connection.execute(
        "UPDATE users SET is_active = COALESCE(archived_was_active, FALSE), archived_at = NULL, archived_was_active = NULL WHERE id = ?",
        [data.userId],
      );
      await writeAudit(
        connection,
        context.userId,
        context.roles[0] ?? "SYSTEM",
        "STAFF_RESTORED",
        data.userId,
        staff.full_name,
        { archived: true },
        { archived: false, isActive: Boolean(staff.is_active) },
      );
    });
    return { ok: true };
  });

export const resetStaffPin = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) =>
    z.object({ userId: z.string().uuid(), pin: z.string().regex(/^\d{4,6}$/) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    requireAdmin(context.roles);
    const { withTransaction } = await import("@/integrations/mysql/db.server");
    const { hashPin } = await import("@/integrations/mysql/auth.server");
    const hash = await hashPin(data.pin);
    await withTransaction(async (connection) => {
      const [staffRows] = await connection.execute<StaffRow[]>(
        "SELECT id, full_name, is_active, archived_at, archived_was_active FROM users WHERE id = ? FOR UPDATE",
        [data.userId],
      );
      const staff = staffRows[0];
      if (!staff) throw new Error("Staff account not found.");
      if (staff.archived_at) throw new Error("Restore this staff account before resetting its PIN.");
      await connection.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
        hash,
        data.userId,
      ]);
      await writeAudit(
        connection,
        context.userId,
        context.roles[0] ?? "SYSTEM",
        "STAFF_PIN_RESET",
        data.userId,
        staff.full_name,
        null,
        { reset: true },
      );
    });
    return { ok: true };
  });
