// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

const envFile = resolve(process.cwd(), ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function offlinePrecachePlugin(): Plugin {
  const projectRoot = process.cwd();
  const publicOutput = resolve(projectRoot, ".output", "public");

  return {
    name: "cantilounge-offline-precache",
    apply: "build",
    async writeBundle(outputOptions, bundle) {
      if (resolve(outputOptions.dir ?? "") !== publicOutput) return;

      const assets = Object.keys(bundle)
        .filter((fileName) => /^assets\/.*\.(?:js|css)$/.test(fileName))
        .sort()
        .map((fileName) => `/${fileName}`);
      if (!assets.some((asset) => asset.endsWith(".js"))) {
        throw new Error("Could not find client JavaScript assets for the offline cache.");
      }

      const version = createHash("sha256")
        .update(`${Date.now()}\n${assets.join("\n")}`)
        .digest("hex")
        .slice(0, 12);
      const workerPath = resolve(projectRoot, "public", "service-worker.js");
      const workerSource = await readFile(workerPath, "utf8");
      if (!workerSource.includes("__BUILD_VERSION__")) {
        throw new Error("The service worker build-version placeholder is missing.");
      }

      await Promise.all([
        writeFile(
          resolve(publicOutput, "offline-precache.json"),
          JSON.stringify({ version, assets }),
        ),
        writeFile(
          resolve(publicOutput, "service-worker.js"),
          workerSource.replace("__BUILD_VERSION__", version),
        ),
      ]);
    },
  };
}

export default defineConfig({
  nitro: {
    preset: "node-server",
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    plugins: [offlinePrecachePlugin()],
    server: {
      port: 5173,
      host: true,
      allowedHosts: [
        ".ngrok-free.dev",
        ".ngrok-free.app",
        ".ngrok.io",
        "bobsled-shorter-unrigged.ngrok-free.dev",
      ],
    },
  },
});
