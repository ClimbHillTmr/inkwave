import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const PLUGIN_PACK_ROUTE = "/__inkwave_plugin_pack.json";

/**
 * Clean-room local plugin-pack middleware.
 * Active ONLY when the user explicitly sets INKWAVE_PLUGIN_PACK_FILE at runtime
 * (dev or preview servers); completely inactive in public static builds.
 */
function inkwavePluginPackMiddleware(): Plugin {
  const servePack = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const reqPath = (req.url ?? "").split("?")[0];
    if (reqPath !== PLUGIN_PACK_ROUTE) {
      next();
      return;
    }
    const packFile = process.env.INKWAVE_PLUGIN_PACK_FILE;
    if (!packFile || !existsSync(packFile)) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: "No local InkWave plugin pack configured" }));
      return;
    }
    try {
      const raw = readFileSync(packFile, "utf8");
      JSON.parse(raw); // Verify syntactically valid JSON before serving
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(raw);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : "Failed to read local plugin pack JSON"
        })
      );
    }
  };

  return {
    name: "inkwave-local-plugin-pack",
    configureServer(server) {
      server.middlewares.use(servePack);
    },
    configurePreviewServer(server) {
      server.middlewares.use(servePack);
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), inkwavePluginPackMiddleware()],
  base: "./",
  build: {
    outDir: "dist",
    sourcemap: false
  }
});
