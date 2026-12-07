import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import { devApiProxy } from "../../scripts/dev-api-proxy.mjs";
import { vedaPageCatalog } from "./scripts/ai-agent-page-catalog.mjs";

const rawPort = process.env.PORT;
const isBuild = process.env.NODE_ENV === "production" || process.argv.includes("build");

if (!rawPort && !isBuild) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = rawPort ? Number(rawPort) : 3000;

if (!isBuild && (Number.isNaN(port) || port <= 0)) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  // Load VITE_* from monorepo root .env (Google Maps key, etc.)
  envDir: path.resolve(import.meta.dirname, "..", ".."),
  plugins: [
    {
      name: "dev-api-proxy",
      configureServer(server) {
        const apiPort = Number(process.env.API_PORT || "8080");
        server.middlewares.use(devApiProxy(apiPort));
      },
    },
    // Veda's page list, read from the sidebar and router so new pages are known automatically.
    vedaPageCatalog(import.meta.dirname),
    react(),
    tailwindcss(),
    ...(process.env.NODE_ENV !== "production"
      ? [
          runtimeErrorOverlay({
            // Replit overlay turns null/non-Error events into "(unknown runtime error)"
            // with an empty stack — usually ResizeObserver noise from Radix dialogs/popovers.
            filter(error) {
              const message = String(error?.message ?? "");
              if (!message || message === "(unknown runtime error)") return false;
              if (/ResizeObserver loop/i.test(message)) return false;
              if (/^Script error\.?$/i.test(message)) return false;
              return true;
            },
          }),
        ]
      : []),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  optimizeDeps: {
    include: ["xlsx", "pdfjs-dist", "jspdf", "jspdf-autotable"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
      "@shared/schema": path.resolve(
        import.meta.dirname,
        "src/operations-8june/types/shared-schema-client.ts",
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/jspdf") || id.includes("node_modules/jspdf-autotable")) {
            return "pdf-vendor";
          }
          if (
            id.includes("node_modules/react-hook-form") ||
            id.includes("node_modules/@hookform") ||
            id.includes("node_modules/zod")
          ) {
            return "forms-vendor";
          }
          if (
            id.includes("node_modules/@radix-ui") ||
            id.includes("node_modules/lucide-react")
          ) {
            return "ui-vendor";
          }
          if (
            id.includes("node_modules/react") ||
            id.includes("node_modules/@tanstack")
          ) {
            return "react-vendor";
          }
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
