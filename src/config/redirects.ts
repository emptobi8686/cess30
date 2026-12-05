/**
 * Addresses of retired features and where they now lead. Read by next.config.ts, so
 * the redirect happens before the route guard. Library was retired as a user-facing
 * feature (decision 0005): its pages go to Learn (Tutorials), its admin pages to the
 * workspace. Its database tables remain until a separate, approved clean-up.
 */
export const RETIRED_ROUTE_REDIRECTS = [
  { source: "/library", destination: "/tutorials", permanent: true },
  { source: "/library/:path*", destination: "/tutorials", permanent: true },
  { source: "/admin/library", destination: "/admin", permanent: true },
  { source: "/admin/library/:path*", destination: "/admin", permanent: true },
  { source: "/api/library/:path*", destination: "/tutorials", permanent: true },
] as const;
