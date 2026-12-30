import type { NextConfig } from "next";

// The component gallery exists only for browser tests. Production builds leave
// INCLUDE_GALLERY unset, so *.gallery.tsx files never become routes.
const includeGallery = process.env.INCLUDE_GALLERY === "1";

/** For every response. The policy for scripts is in src/proxy.ts, because it changes with each request. */
const securityHeaders = Object.entries({
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
}).map(([key, value]) => ({ key, value }));

const config: NextConfig = {
  poweredByHeader: false,
  // Otherwise the development server writes an AGENTS.md into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  serverExternalPackages: ["pg-boss"],
  distDir: includeGallery ? ".next-e2e" : ".next",
  pageExtensions: includeGallery ? ["gallery.tsx", "tsx", "ts"] : ["tsx", "ts"],
};

export default config;
