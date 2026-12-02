export const ROLES = ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"] as const;
export type Role = (typeof ROLES)[number];

export function hasAny(roles: Role[], wanted: Role[]) {
  return roles.some((r) => wanted.includes(r));
}

export const peso = (n: number | string) =>
  `₱${Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
