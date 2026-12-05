import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { buildIdPlugin } from "./scripts/build-id.mjs";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

function ownedCardsPlugin(): Plugin {
  return {
    name: "app-builder:owned-cards",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const raw = (req.url ?? "").split("?", 1)[0] ?? "";
        let url = raw;
        try {
          url = decodeURIComponent(raw);
        } catch {
          return next();
        }
        const match = /^\/cards\/owned\/([a-f0-9]{32})\/([a-z0-9./_-]+)$/i.exec(url);
        if (!match) return next();
        const rel = match[2];
        if (rel.includes("..")) return next();
        const root = join(server.config.root, "data", "cards", "owned");
        const file = normalize(join(root, match[1], rel));
        if (file !== join(root, match[1], rel) || !file.startsWith(root + sep)) return next();
        if (!existsSync(file) || !statSync(file).isFile()) return next();
        const type =
          file.endsWith(".png") ? "image/png"
          : file.endsWith(".jpg") || file.endsWith(".jpeg") ? "image/jpeg"
          : file.endsWith(".svg") ? "image/svg+xml"
          : file.endsWith(".json") ? "application/json"
          : file.endsWith(".csv") ? "text/csv; charset=utf-8"
          : "application/octet-stream";
        res.setHeader("content-type", type);
        res.setHeader("cache-control", "no-cache");
        createReadStream(file).on("error", () => next()).pipe(res);
      });
    },
  };
}
function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

function hideSolaceSeedPlugin(): Plugin {
  return {
    name: "app-builder:hide-solace-seed",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let pathOnly = (req.url ?? "").split("?", 1)[0] ?? "";
        try {
          pathOnly = decodeURIComponent(pathOnly);
        } catch {
          // Keep the raw path if it is not valid encoding.
        }
        pathOnly = pathOnly.toLowerCase();
        if (
          pathOnly.includes("/solace/") &&
          (pathOnly.endsWith(".txt") || pathOnly.endsWith(".md") || pathOnly.includes("/solace/sources/") || pathOnly.includes("/solace/locked.server"))
        ) {
          res.statusCode = 404;
          res.setHeader("content-type", "text/plain; charset=utf-8");
          res.end("Not found");
          return;
        }
        next();
      });
    },
  };
}

function serverOnlyPackages(): Plugin {
  const blocked = (id: string) =>
    id === "pg" ||
    id === "sharp" ||
    id === "@electric-sql/pglite" ||
    id.startsWith("pg/") ||
    id.startsWith("@img/") ||
    id.startsWith("@electric-sql/pglite/");
  return {
    name: "app-builder:server-only-packages",
    enforce: "pre",
    resolveId(id) {
      if (!blocked(id)) return null;
      // Sharp and the database drivers are native or multi‑megabyte. The
      // browser must not bundle them, and the server build must not load the
      // native binding just to package the app.
      if (id === "sharp" || id.startsWith("@img/") || this.environment?.name === "client") {
        return { id, external: true };
      }
      return null;
    },
  };
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 *
 * Vite awaiting the hook puts this on time-to-first-render, so an app with no
 * migrations — no schema to apply — skips it entirely rather than paying for a
 * PGLite instance it never queries.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

/**
 * Live-preview OAuth popup — handled HERE so the agent never has to create a
 * `/auth/popup` route (and cannot break it by scaffolding a React page that
 * paints the full app shell in the popup).
 *
 * `signIn` (client.ts) opens `/auth/popup?providerId=…` in a top-level window.
 * This middleware runs before TanStack Start, calls `handleAuthPopupRequest`,
 * and returns the 302 / completion HTML. Deployed apps do not use the popup
 * (full-page OAuth redirect), so `apply: "serve"` is enough.
 */
function authPopupPlugin(): Plugin {
  return {
    name: "app-builder:auth-popup",
    apply: "serve",
    configureServer(server) {
      // Register immediately (not in a returned post-hook) so we run BEFORE
      // TanStack Start / the SPA HTML fallback. A model-authored
      // `src/routes/auth/popup.tsx` React page must never win this path.
      server.middlewares.use(async (req, res, next) => {
        try {
          const rawUrl = req.url ?? "";
          const pathOnly = rawUrl.split("?", 1)[0] ?? "";
          if (pathOnly !== "/auth/popup") {
            next();
            return;
          }
          if ((req.method ?? "GET").toUpperCase() !== "GET") {
            res.statusCode = 405;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("Method Not Allowed");
            return;
          }

          const host = String(
            req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:8080",
          );
          const proto = String(
            req.headers["x-forwarded-proto"] ??
              ((req.socket as { encrypted?: boolean } | undefined)?.encrypted ? "https" : "http"),
          );
          const requestHeaders = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const v of value) requestHeaders.append(key, v);
            } else {
              requestHeaders.set(key, value);
            }
          }
          // Ensure Host is the public preview host so Better Auth's dynamic
          // baseURL / redirect_uri match the popup origin.
          if (!requestHeaders.has("host")) requestHeaders.set("host", host);

          const request = new Request(`${proto}://${host}${rawUrl}`, {
            method: "GET",
            headers: requestHeaders,
          });

          const mod = (await server.ssrLoadModule("/src/lib/auth/popup.server.ts")) as {
            handleAuthPopupRequest: (req: Request) => Promise<Response>;
          };
          const response = await mod.handleAuthPopupRequest(request);

          res.statusCode = response.status;
          // Preserve multiple Set-Cookie headers (OAuth state + session).
          const setCookies =
            typeof response.headers.getSetCookie === "function"
              ? response.headers.getSetCookie()
              : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            res.setHeader(key, value);
          });
          for (const cookie of setCookies) {
            res.appendHeader("set-cookie", cookie);
          }
          const body = Buffer.from(await response.arrayBuffer());
          res.end(body);
        } catch (err) {
          console.error("[app-builder] /auth/popup handler failed:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("auth popup failed");
          }
        }
      });
    },
  };
}

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// The dev server starts once `src/router.tsx` and `src/routes/` exist — see
// AGENTS.md § "First scaffold".
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    hideSolaceSeedPlugin(),
    buildIdPlugin(),
    ownedCardsPlugin(),
    pgliteBootstrapPlugin(),
    // Before tanstackStart so /auth/popup never falls through to the SPA.
    authPopupPlugin(),
    // Dev-only /__app-env, read by scripts/check-auth-invariant.mjs.
    appEnvPlugin(),
    serverOnlyPackages(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro.
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: "vercel",
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
          }),
        ]
      : []),
    viteReact(),
  ],
}));
