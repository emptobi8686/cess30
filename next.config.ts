import type { NextConfig } from "next";
import { supabaseImagePattern } from "./src/features/profile/avatar";
import { securityHeaders } from "./src/lib/security/csp";
import { r2Origin } from "./src/lib/storage/r2-config";
import { RETIRED_ROUTE_REDIRECTS } from "./src/config/redirects";

const avatarPattern = supabaseImagePattern(process.env.NEXT_PUBLIC_SUPABASE_URL);

const nextConfig: NextConfig = {
  async redirects() {
    return RETIRED_ROUTE_REDIRECTS.map((r) => ({ ...r }));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          production: process.env.NODE_ENV === "production",
          r2Origin: r2Origin(process.env),
        }),
      },
    ];
  },
  images: {
    // Profile pictures are served from the project's public Storage bucket only (BP-026).
    remotePatterns: avatarPattern ? [avatarPattern] : [],
  },
  experimental: {
    agentFeedback: true,
  },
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
