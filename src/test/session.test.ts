import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  getMysqlSession: vi.fn(),
}));

vi.mock("../integrations/mysql/auth.functions", () => ({
  getMysqlSession: authMocks.getMysqlSession,
}));

vi.mock("../integrations/mysql/client", () => ({
  mysql: { from: vi.fn() },
}));

import { loadStaffSession } from "../lib/session";

const cachedSession = {
  userId: "00000000-0000-4000-8000-000000000001",
  fullName: "Cached staff",
  roles: ["CASHIER"],
};

describe("offline staff session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  it("uses the cached staff session when the session request fails due to network loss", async () => {
    localStorage.setItem("cl-staff-session", JSON.stringify(cachedSession));
    authMocks.getMysqlSession.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(loadStaffSession()).resolves.toEqual(cachedSession);
  });

  it("does not use a cached session after an authorization failure", async () => {
    localStorage.setItem("cl-staff-session", JSON.stringify(cachedSession));
    authMocks.getMysqlSession.mockRejectedValue(new Error("Unauthorized"));

    await expect(loadStaffSession()).rejects.toThrow("Unauthorized");
  });
});
