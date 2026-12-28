/** @type {import('next').NextConfig} */
const rawApiBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim().replace(/\/$/, "");
const apiOrigin =
  (process.env.INTERNAL_API_URL || "").trim().replace(/\/$/, "") ||
  (rawApiBase && rawApiBase !== "same-origin" ? rawApiBase : "http://127.0.0.1:8000");

const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  async rewrites() {
    // Only proxy /api/* and /v1/* in Next server mode when targeting an upstream origin.
    if (rawApiBase === "same-origin") {
      return [];
    }
    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
      {
        source: "/v1/:path*",
        destination: `${apiOrigin}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
