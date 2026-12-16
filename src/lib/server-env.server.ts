import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let loaded = false;
const googleDriveEnvKeys = [
  "GOOGLE_DRIVE_CLIENT_ID",
  "GOOGLE_DRIVE_CLIENT_SECRET",
  "GOOGLE_DRIVE_REFRESH_TOKEN",
];

function findLocalEnvFile() {
  const startDirectories = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const startDirectory of startDirectories) {
    let directory = startDirectory;
    while (true) {
      const envFile = resolve(directory, ".env");
      if (existsSync(envFile)) return envFile;
      const parent = dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  }
  return null;
}

export function loadLocalServerEnv() {
  if (loaded) return;
  const envFile = findLocalEnvFile();
  if (envFile) {
    for (const key of googleDriveEnvKeys) {
      if (process.env[key] === "") delete process.env[key];
    }
    process.loadEnvFile(envFile);
  }
  loaded = true;
}
