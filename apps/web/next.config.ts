import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

// One .env lives at the repo root (shared with the API). Next only reads apps/web/.env*,
// so copy root values in here; anything already set (shell or apps/web/.env*) wins.
const rootEnv = path.resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    if (process.env[key] === undefined && value !== undefined) process.env[key] = value;
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Dev only: let other hosts load the dev bundle (127.0.0.1, or a phone on your Wi-Fi via
  // DEV_ALLOWED_ORIGINS=192.168.1.20,...). Production builds ignore this.
  allowedDevOrigins: ["127.0.0.1", ...(process.env.DEV_ALLOWED_ORIGINS ?? "").split(",").filter(Boolean)],
  async headers() {
    return [
      {
        // The service worker must never be cached, or updates never reach installed PWAs.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
