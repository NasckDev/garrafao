import type { NextConfig } from "next";
import { IMAGE_HOSTS, PROFILE_IMAGE_DOMAIN } from "./src/lib/urls";

const isDev = process.env.NODE_ENV === "development";
/** Em desenvolvimento (ou num build local com GARRAFAO_API_ORIGIN) a API FastAPI roda à parte; na Vercel o vercel.json roteia. */
const API_ORIGIN = process.env.GARRAFAO_API_ORIGIN ?? "http://127.0.0.1:8000";
const PROXY_API = isDev || Boolean(process.env.GARRAFAO_API_ORIGIN);
const ANALYTICS = "https://nasck.vercel.app";

/**
 * CSP sem nonce: o app usa prerender parcial (cacheComponents), incompatível com nonce por requisição.
 * Por isso os scripts inline do próprio Next exigem 'unsafe-inline'; todo o resto fica restrito.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${ANALYTICS}${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${IMAGE_HOSTS.map((host) => `https://${host}`).join(" ")} https://*.${PROFILE_IMAGE_DOMAIN}`,
  "font-src 'self'",
  `connect-src 'self' ${ANALYTICS}${isDev ? " ws: http://127.0.0.1:*" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  outputFileTracingIncludes: { "/api/card/[...parts]": ["./src/assets/fonts/**"] },
  images: {
    unoptimized: true,
    remotePatterns: [
      ...IMAGE_HOSTS.map((hostname) => ({ protocol: "https" as const, hostname, pathname: "/**" })),
      { protocol: "https" as const, hostname: `**.${PROFILE_IMAGE_DOMAIN}`, pathname: "/**" },
    ],
  },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
  async rewrites() {
    if (!PROXY_API) return [];
    return [{ source: "/api/v1/:path*", destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
};

export default nextConfig;
