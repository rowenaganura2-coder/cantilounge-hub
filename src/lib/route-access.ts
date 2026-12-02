import { redirect } from "@tanstack/react-router";
import { toast } from "sonner";
import type { Role } from "./staff-auth";
import { homeFor } from "./session";

export function requireRouteRoles(roles: Role[], allowed: Role[]) {
  if (roles.some((role) => allowed.includes(role))) return;
  toast.error("Access Restricted", {
    description: "Your staff role does not allow access to that section.",
  });
  throw redirect({ to: homeFor(roles) });
}
