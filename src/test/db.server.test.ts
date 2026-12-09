import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createPool } = vi.hoisted(() => ({
  createPool: vi.fn(),
}));

vi.mock("mysql2/promise", () => ({ createPool }));

describe("MySQL pool configuration", () => {
  beforeEach(() => {
    vi.resetModules();
    createPool.mockClear();
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the Cloud Run socket for a configured Cloud SQL instance", async () => {
    vi.stubEnv("DATABASE_URL", "mysql://cafe_app:test-password@127.0.0.1:3306/cantilounge_hub");
    vi.stubEnv("CLOUD_SQL_INSTANCE_CONNECTION_NAME", "demo-project:asia-southeast1:cafe-db");

    const { getPool } = await import("../integrations/mysql/db.server");
    getPool();

    expect(createPool).toHaveBeenCalledWith(
      expect.objectContaining({
        socketPath: "/cloudsql/demo-project:asia-southeast1:cafe-db",
        user: "cafe_app",
        password: "test-password",
        database: "cantilounge_hub",
      }),
    );
    expect(createPool.mock.calls[0]?.[0]).not.toHaveProperty("host");
  });

  it("retains the TCP and TLS configuration for TiDB Cloud", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "mysql://cafe_app:test-password@gateway.example.tidbcloud.com:4000/cantilounge_hub",
    );
    vi.stubEnv("CLOUD_SQL_INSTANCE_CONNECTION_NAME", "");

    const { getPool } = await import("../integrations/mysql/db.server");
    getPool();

    expect(createPool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "gateway.example.tidbcloud.com",
        port: 4000,
        ssl: { rejectUnauthorized: true },
      }),
    );
  });

  it("requires DATABASE_URL when a Cloud SQL instance is configured", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("CLOUD_SQL_INSTANCE_CONNECTION_NAME", "demo-project:asia-southeast1:cafe-db");

    const { getPool } = await import("../integrations/mysql/db.server");

    expect(() => getPool()).toThrow(
      "DATABASE_URL is required when CLOUD_SQL_INSTANCE_CONNECTION_NAME is set.",
    );
    expect(createPool).not.toHaveBeenCalled();
  });
});
