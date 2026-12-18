import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync, statSync, existsSync } from "node:fs";
import { basename, dirname, relative, join } from "node:path";
import { compile } from "./compiler.js";
import { load } from "./source.js";
import { preset, presets } from "./setup.js";
import type { Options, Mapping } from "./model.js";
import { publish, withLibrary } from "./library.js";

export function serve(
  config: Options & { path: string },
  filter = "",
  type = "",
  launch = true,
  onReady?: (url: string) => void,
) {
  const secret = randomBytes(20).toString("hex");
  const route = "/" + secret + "/";
  let origin = "";
  const assets = new Map([
    ["", "text/html"],
    ["app.js", "text/javascript"],
    ["style.css", "text/css"],
    ["inter.woff2", "font/woff2"],
  ]);
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    const path = req.url?.slice(route.length) ?? "";
    if (
      "http://" + req.headers.host !== origin ||
      !req.url?.startsWith(route)
    ) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (req.method === "GET" && assets.has(path)) {
        res.setHeader("Content-Type", assets.get(path) + "; charset=utf-8");
        res.end(
          readFileSync(
            new URL("../web/" + (path || "index.html"), import.meta.url),
          ),
        );
        return;
      }
      if (
        req.method !== "POST" ||
        req.headers.origin !== origin ||
        req.headers["content-type"] !== "application/json" ||
        !["review", "export"].includes(path)
      ) {
        res.writeHead(403).end();
        return;
      }
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 512000) throw Error("Rules exceed 512 KB");
      }
      const request = JSON.parse(body);
      const tokens = load(config.source);
      const keys = [...tokens.keys()];
      const naming =
        request.scheme === "project"
          ? config.naming
          : request.scheme === "auto"
            ? undefined
            : request.scheme === "custom"
              ? request.naming
              : preset(request.scheme, keys);
      const rows: Mapping[] = [];
      const library = compile(tokens, config.rem ?? 16, naming, (row) =>
        rows.push(row),
      );
      const revision = createHash("sha256")
        .update(JSON.stringify(library))
        .digest("hex");
      res.setHeader("Content-Type", "application/json");
      if (path === "export") {
        if (request.revision !== revision)
          throw Error("The source changed. Refresh before exporting.");
        withLibrary(library, config.output, publish);
        res.end(JSON.stringify({ count: tokens.size }));
        return;
      }
      const root = dirname(config.path);
      const archive = join(config.source, "dtcg-tokens.zip");
      const file = existsSync(archive) ? archive : config.source;
      const studio = tokens.values().next().value?.studio
        ? {
            paths: new Set([...tokens.values()].map((t) => t.studio?.path))
              .size,
            sets: new Set(
              [...tokens.values()].map((t) => t.studio?.set).filter(Boolean),
            ).size,
            file: basename(file),
            updated: statSync(file).mtime,
          }
        : null;
      res.end(
        JSON.stringify({
          rows,
          studio,
          revision,
          tokens: Object.fromEntries(tokens),
          presets,
          filter,
          type,
          output: config.output,
          project: basename(root),
          config: {
            source: relative(root, config.source) || ".",
            output: relative(root, config.output) || ".",
            rem: config.rem ?? 16,
            naming,
          },
        }),
      );
    } catch (error) {
      res.writeHead(400).end(
        JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") return;
    origin = "http://127.0.0.1:" + address.port;
    const url = origin + route;
    onReady?.(url);
    console.log("Local preview " + url + "\nPress Ctrl+C to stop.");
    if (launch) {
      const [cmd, ...args] =
        process.platform === "darwin"
          ? ["open", url]
          : process.platform === "win32"
            ? ["explorer.exe", url]
            : ["xdg-open", url];
      spawn(cmd, args, { stdio: "ignore" })
        .on("error", () => console.warn("Open the URL above in your browser."))
        .unref();
    }
  });
  return server;
}
