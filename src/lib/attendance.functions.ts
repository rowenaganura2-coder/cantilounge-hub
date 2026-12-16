import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMysqlAuth } from "@/integrations/mysql/auth-middleware";

const descriptorInput = z.array(z.number().finite()).length(128);
const clockActionInput = z.object({
  descriptor: descriptorInput,
  action: z.enum(["CLOCK_IN", "CLOCK_OUT"]),
  breakMinutes: z.number().int().min(0).max(240).default(0),
});

type FaceRecord = {
  user_id: string;
  descriptor: number[] | string;
} & import("mysql2/promise").RowDataPacket;

const faceMatchThreshold = 0.48;

function storedDescriptor(value: FaceRecord["descriptor"]): number[] | null {
  const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!Array.isArray(parsed) || parsed.length !== 128) return null;
  if (!parsed.every((part) => typeof part === "number" && Number.isFinite(part))) return null;
  return parsed;
}

function distance(left: number[], right: number[]) {
  let total = 0;
  for (let index = 0; index < left.length; index += 1) {
    const value = left[index];
    const other = right[index];
    if (value === undefined || other === undefined) return Number.POSITIVE_INFINITY;
    total += (value - other) ** 2;
  }
  return Math.sqrt(total);
}

export function isFaceAlreadyEnrolled(
  descriptor: number[],
  faceRecords: Pick<FaceRecord, "descriptor">[],
) {
  return faceRecords.some((record) => {
    const saved = storedDescriptor(record.descriptor);
    return saved !== null && distance(descriptor, saved) <= faceMatchThreshold;
  });
}

export function findMatchingFaceDescriptor(
  descriptor: number[],
  faceRecords: Pick<FaceRecord, "user_id" | "descriptor">[],
): Pick<FaceRecord, "user_id" | "descriptor"> | null {
  const matches = faceRecords
    .flatMap((profile) => {
      const saved = storedDescriptor(profile.descriptor);
      return saved ? [{ profile, distance: distance(descriptor, saved) }] : [];
    })
    .sort((a, b) => a.distance - b.distance);
  const best = matches[0];
  if (!best || best.distance > faceMatchThreshold) return null;
  if (matches[1] && matches[1].distance - best.distance < 0.04) return null;
  return best.profile;
}

async function findMatch(descriptor: number[], userId: string) {
  const { queryRows } = await import("@/integrations/mysql/db.server");
  const faceRecords = await queryRows<FaceRecord>(
    "SELECT user_id, descriptor FROM staff_face_descriptors WHERE user_id = ?",
    [userId],
  );
  const match = findMatchingFaceDescriptor(descriptor, faceRecords);
  if (!match) return { profile: null, enrolled: faceRecords.length > 0 };
  const profiles = await queryRows<
    { id: string; full_name: string } & import("mysql2/promise").RowDataPacket
  >("SELECT id, full_name FROM users WHERE id = ? AND is_active = TRUE LIMIT 1", [match.user_id]);
  return { profile: profiles[0] ?? null, enrolled: faceRecords.length > 0 };
}

export const saveFaceEnrollment = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ descriptor: descriptorInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { execute, queryRows } = await import("@/integrations/mysql/db.server");
    const currentEnrollment = await queryRows<FaceRecord>(
      "SELECT user_id, descriptor FROM staff_face_descriptors WHERE user_id = ? LIMIT 1",
      [context.userId],
    );
    if (currentEnrollment.length > 0) {
      throw new Error("A face is already enrolled. Remove it before enrolling a different face.");
    }
    const faceRecords = await queryRows<FaceRecord>(
      "SELECT user_id, descriptor FROM staff_face_descriptors",
    );
    if (isFaceAlreadyEnrolled(data.descriptor, faceRecords)) {
      throw new Error("This face is already enrolled to a staff account.");
    }
    await execute(
      "INSERT INTO staff_face_descriptors (user_id, descriptor, enrolled_at) VALUES (?, ?, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE descriptor = VALUES(descriptor), enrolled_at = VALUES(enrolled_at)",
      [context.userId, JSON.stringify(data.descriptor)],
    );
    return { saved: true };
  });

export const getFaceEnrollmentStatus = createServerFn({ method: "GET" })
  .middleware([requireMysqlAuth])
  .handler(async ({ context }) => {
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const records = await queryRows<{ user_id: string } & import("mysql2/promise").RowDataPacket>(
      "SELECT user_id FROM staff_face_descriptors WHERE user_id = ? LIMIT 1",
      [context.userId],
    );
    return { enrolled: records.length > 0 };
  });

export const removeFaceEnrollment = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .handler(async ({ context }) => {
    const { execute } = await import("@/integrations/mysql/db.server");
    const result = await execute("DELETE FROM staff_face_descriptors WHERE user_id = ?", [
      context.userId,
    ]);
    return { removed: result.affectedRows > 0 };
  });

export const matchStaffFace = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ descriptor: descriptorInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const result = await findMatch(data.descriptor, context.userId);
    if (!result.profile) return { candidate: null, enrolled: result.enrolled };
    const profile = result.profile;
    const [roles, shifts] = await Promise.all([
      queryRows<{ role: string } & import("mysql2/promise").RowDataPacket>(
        "SELECT role FROM user_roles WHERE user_id = ? ORDER BY role",
        [profile.id],
      ),
      queryRows<{ clock_in: string } & import("mysql2/promise").RowDataPacket>(
        "SELECT clock_in FROM attendance_logs WHERE user_id = ? AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1",
        [profile.id],
      ),
    ]);
    return {
      candidate: {
        fullName: profile.full_name,
        role: roles.map((item) => item.role).join(", "),
        clockedIn: Boolean(shifts[0]),
      },
      enrolled: result.enrolled,
    };
  });

export const recordFaceAttendance = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => clockActionInput.parse(input))
  .handler(async ({ data, context }) => {
    const { profile } = await findMatch(data.descriptor, context.userId);
    if (!profile || profile.id !== context.userId) {
      throw new Error("No matching staff face was found for your account.");
    }
    const { runMysqlRpc } = await import("@/integrations/mysql/rpc.server");
    await runMysqlRpc("record_verified_attendance", {
      _user_id: profile.id,
      _action: data.action,
      _break_minutes: data.breakMinutes,
      _verification_method: "FACE_ID",
      _override_by: null,
    });
    return { fullName: profile.full_name, action: data.action };
  });

export const recordAdminPinOverride = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) =>
    z
      .object({
        targetUserId: z.string().uuid(),
        adminPin: z.string().regex(/^\d{4,6}$/),
        action: z.enum(["CLOCK_IN", "CLOCK_OUT"]),
        breakMinutes: z.number().int().min(0).max(240).default(0),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (!context.roles.includes("ADMIN") && !context.roles.includes("OWNER")) {
      throw new Error("Only an admin can authorize a PIN override.");
    }
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const adminRows = await queryRows<
      { password_hash: string } & import("mysql2/promise").RowDataPacket
    >("SELECT password_hash FROM users WHERE id = ? AND is_active = TRUE LIMIT 1", [
      context.userId,
    ]);
    const admin = adminRows[0];
    const { verifyPin } = await import("@/integrations/mysql/auth.server");
    if (!admin || !(await verifyPin(data.adminPin, admin.password_hash))) {
      throw new Error("Admin PIN verification failed.");
    }
    const targetQuery =
      data.action === "CLOCK_OUT"
        ? "SELECT id, full_name FROM users WHERE id = ? LIMIT 1"
        : "SELECT id, full_name FROM users WHERE id = ? AND is_active = TRUE LIMIT 1";
    const targets = await queryRows<
      { id: string; full_name: string } & import("mysql2/promise").RowDataPacket
    >(targetQuery, [data.targetUserId]);
    const target = targets[0];
    if (!target) throw new Error("Could not find active staff member.");
    const { runMysqlRpc } = await import("@/integrations/mysql/rpc.server");
    await runMysqlRpc("record_verified_attendance", {
      _user_id: target.id,
      _action: data.action,
      _break_minutes: data.breakMinutes,
      _verification_method: "PIN_OVERRIDE",
      _override_by: context.userId,
    });
    return { fullName: target.full_name, action: data.action };
  });
