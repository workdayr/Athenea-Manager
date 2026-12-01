import type { NextConfig } from "next";

// URL del backend BetterAuth. En desarrollo local apunta al backend en
// localhost:3001; dentro de Docker Compose se hornea como build arg
// BACKEND_URL=http://api:3001 (ver docker-compose.yml y Dockerfile). El
// navegador solo habla con Caddy, que envia todo a este servidor Next.
const backendURL = process.env.BACKEND_URL ?? "http://localhost:3001";

// En desarrollo, Next bloquea sus recursos (HMR, fuentes, chunks) cuando se
// abre la app desde otra IP de la red local. Se habilitan solo los hosts
// declarados en ALLOWED_DEV_ORIGINS (lista separada por comas); sin la
// variable el comportamiento no cambia.
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  allowedDevOrigins,
  experimental: {
    // El proxy de `rewrites()` corta las peticiones a los 30s por defecto.
    // `askAssistant` es sincrono (espera a Ollama) y tarda ~40s, asi que el
    // navegador recibia ECONNRESET ("socket hang up") en vez de la respuesta.
    // Se deja por encima del timeout del backend (AI_REQUEST_TIMEOUT_MS=90s)
    // para que, si el RAG falla, llegue su mensaje GraphQL y no un corte de red.
    proxyTimeout: 120_000,
  },
  // Proxy: el navegador solo habla con su mismo origen
  // (http://localhost:3000/api/auth/*) y Next reenvia al backend lado
  // servidor. Asi CORS, preflights y orígenes alternos (127.0.0.1, IPs de
  // red) dejan de afectar al flujo de login/registro.
  async rewrites() {
    return [
      {
        source: "/api/auth/:path*",
        destination: `${backendURL}/api/auth/:path*`,
      },
      // US 2.1: GraphQL de dominio y uploads REST via mismo origen
      // (evita CORS y reenvia el header Authorization al backend).
      {
        source: "/api/graphql",
        destination: `${backendURL}/graphql`,
      },
      {
        source: "/api/projects/:path*",
        destination: `${backendURL}/v1/projects/:path*`,
      },
      // US 5.2: Subida de evidencia de tareas (Milestones)
      {
        source: "/api/milestones/:path*",
        destination: `${backendURL}/v1/milestones/:path*`,
      },
      // F1-05: Descarga protegida y streaming de documentos (RNF-005)
      {
        source: "/api/documents/:path*",
        destination: `${backendURL}/v1/documents/:path*`,
      },
      // F1-10: Descarga del dictamen PDF (RF-019)
      {
        source: "/api/decisions/:path*",
        destination: `${backendURL}/v1/decisions/:path*`,
      },
      // F2-05: Exportacion de reportes CSV/PDF (RF-008)
      {
        source: "/api/reports/:path*",
        destination: `${backendURL}/v1/reports/:path*`,
      },
    ];
  },
};

export default nextConfig;