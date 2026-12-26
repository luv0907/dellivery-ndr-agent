import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Everything here is live data (chats, metrics), so no static caching of routes.
  cacheComponents: false,
  // PGlite (local fallback DB) ships WASM; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
