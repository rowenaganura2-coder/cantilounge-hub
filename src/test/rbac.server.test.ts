import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionState = vi.hoisted(() => ({ roles: [] as string[] }));

vi.mock("../integrations/mysql/auth.server", () => ({
  requireStaff: async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    full_name: "Test staff",
    is_active: 1,
    roles: sessionState.roles,
  }),
}));

vi.mock("../integrations/mysql/db.server", () => ({
  execute: vi.fn(),
  identifier: (value: string) => `\`${value}\``,
  queryRows: vi.fn(async () => []),
  sqlValue: (value: unknown) => value,
  withTransaction: vi.fn(),
}));

import { runMysqlRpc } from "@/integrations/mysql/rpc.server";
import { assertPermission, type PermissionActor } from "@/integrations/mysql/query.server";
import type { MysqlRole } from "@/integrations/mysql/auth.functions";

describe("MySQL RPC role enforcement", () => {
  beforeEach(() => {
    sessionState.roles = [];
  });

  describe("MySQL table role enforcement", () => {
    const actor = (roles: MysqlRole[]): PermissionActor => ({
      id: "00000000-0000-4000-8000-000000000001",
      roles,
    });

    it("allows managers to toggle menu availability but not edit menu details", () => {
      expect(() =>
        assertPermission("menu_items", "update", actor(["MANAGER"]), { is_available: false }),
      ).not.toThrow();
      expect(() =>
        assertPermission("menu_items", "update", actor(["MANAGER"]), { base_price: 999 }),
      ).toThrow("Forbidden");
    });

    it("keeps menu administration and staff mutations restricted to admins", () => {
      expect(() =>
        assertPermission("menu_items", "update", actor(["OWNER"]), { base_price: 999 }),
      ).not.toThrow();
      expect(() =>
        assertPermission("staff_profiles", "update", actor(["ADMIN"]), { is_active: false }),
      ).toThrow("Staff account changes must use staff management operations.");
      expect(() =>
        assertPermission("ingredients", "update", actor(["CASHIER"]), { is_available: false }),
      ).toThrow("Forbidden");
    });
    it("allows owners and admins to manage recipes while managers remain read-only", () => {
      const actorFor = (roles: MysqlRole[]): PermissionActor => ({
        id: "00000000-0000-4000-8000-000000000001",
        roles,
      });
      for (const role of ["OWNER", "ADMIN"] as const) {
        expect(() =>
          assertPermission("recipe_ingredients", "select", actorFor([role]), {}),
        ).not.toThrow();
        for (const operation of ["insert", "upsert", "delete"]) {
          expect(() =>
            assertPermission("recipe_ingredients", operation, actorFor([role]), {}),
          ).not.toThrow();
        }
      }
      expect(() =>
        assertPermission("recipe_ingredients", "select", actorFor(["MANAGER"]), {}),
      ).not.toThrow();
      expect(() =>
        assertPermission("recipe_ingredients", "upsert", actorFor(["MANAGER"]), {}),
      ).toThrow("Forbidden");
    });

    it("allows every staff role to read order history without granting order mutations", () => {
      for (const role of ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"] as const) {
        for (const table of ["orders", "order_items"]) {
          expect(() => assertPermission(table, "select", actor([role]), {})).not.toThrow();
          expect(() => assertPermission(table, "update", actor([role]), {})).toThrow();
        }
      }
      expect(() => assertPermission("orders", "select", actor([]), {})).toThrow("Order changes");
    });
  });

  it.each([
    ["CASHIER", "adjust_stock", {}],
    ["BARISTA", "get_income_analytics", {}],
    ["KITCHEN", "settle_order", {}],
    [
      "CASHIER",
      "mark_order_items_ready",
      { _item_ids: ["item-id"], _station: "BARISTA", _status: "READY" },
    ],
    [
      "BARISTA",
      "mark_order_items_ready",
      { _item_ids: ["item-id"], _station: "KITCHEN", _status: "READY" },
    ],
  ] as const)("%s cannot call restricted operation %s", async (role, operation, args) => {
    sessionState.roles = [role];
    await expect(runMysqlRpc(operation, args)).rejects.toThrow("Forbidden");
  });

  it.each(["OWNER", "ADMIN"] as const)(
    "%s can read income analytics when there are no completed orders",
    async (role) => {
      sessionState.roles = [role];
      await expect(
        runMysqlRpc("get_income_analytics", {
          _start: "2026-01-01T00:00:00.000Z",
          _end: "2026-01-02T00:00:00.000Z",
        }),
      ).resolves.toEqual([]);
    },
  );
});
