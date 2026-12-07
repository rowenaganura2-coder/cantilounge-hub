import { getMysqlSession } from "@/integrations/mysql/auth.functions";
import { mysql } from "@/integrations/mysql/client";
import type { Role } from "./staff-auth";

export type StaffSession = {
  userId: string;
  fullName: string;
  roles: Role[];
};

// Cached in localStorage so the POS can boot offline after a prior sign-in.
const KEY = "cl-staff-session";

function readCachedStaffSession(): StaffSession | null {
  const cached = localStorage.getItem(KEY);
  return cached ? (JSON.parse(cached) as StaffSession) : null;
}

function isNetworkFailure(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : String(error);
  return /failed to fetch|network error|network request failed|internet disconnected|load failed/i.test(
    message,
  );
}

export async function loadStaffSession(): Promise<StaffSession | null> {
  if (!navigator.onLine) {
    return readCachedStaffSession();
  }
  try {
    const session = await getMysqlSession();
    if (!session) return null;
    const [{ data: profile }, { data: roles }] = await Promise.all([
      mysql
        .from("staff_profiles")
        .select("full_name, is_active")
        .eq("id", session.userId)
        .maybeSingle(),
      mysql.from("user_roles").select("role").eq("user_id", session.userId),
    ]);
    if (!profile || !profile.is_active) return null;
    const staff: StaffSession = {
      userId: session.userId,
      fullName: profile.full_name,
      roles: (roles ?? []).map((r) => r.role as Role),
    };
    localStorage.setItem(KEY, JSON.stringify(staff));
    return staff;
  } catch (error) {
    if (isNetworkFailure(error)) {
      const cached = readCachedStaffSession();
      if (cached) return cached;
    }
    throw error;
  }
}

export function clearStaffSessionCache() {
  localStorage.removeItem(KEY);
}

export function homeFor(roles: Role[]): "/pos" | "/orders" | "/clock" {
  if (roles.some((r) => ["OWNER", "ADMIN", "MANAGER", "CASHIER"].includes(r))) return "/pos";
  if (roles.some((r) => r === "BARISTA" || r === "KITCHEN")) return "/orders";
  return "/clock";
}
