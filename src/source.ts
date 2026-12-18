import { studioModes } from "./studio.js";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Token } from "./model.js";
const read = (file: string) => readFileSync(file, "utf8");

export function load(source: string) {
  const studio = studioModes(source);
  if (studio) return studio;
  const tokens = new Map<string, Token>();
  function walk(obj: unknown, path: string[], inherited?: string) {
    const key = path.join(".");
    if (!obj || typeof obj !== "object" || Array.isArray(obj))
      throw Error("Expected token at " + key);
    const node = obj as Record<string, unknown>;
    const type = node.$type ?? node.type ?? inherited;
    if ("$value" in obj || ("value" in obj && typeof type === "string")) {
      if (tokens.has(key)) throw Error("Duplicate token " + key);
      if (type != null && (typeof type !== "string" || !type))
        throw Error("Invalid type at " + key);
      tokens.set(key, {
        type: type ?? "value",
        value: "$value" in node ? node.$value : node.value,
      });
    } else {
      for (const [k, v] of Object.entries(obj))
        if (!k.startsWith("$") || k === "$root")
          walk(
            v,
            k === "$root" ? path : [...path, k],
            typeof node.$type === "string" ? node.$type : inherited,
          );
    }
  }
  function visit(file: string) {
    if (file.endsWith(".json")) {
      try {
        return walk(JSON.parse(read(file)), []);
      } catch (error) {
        throw Error(
          file +
            ": " +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    }
    for (const entry of readdirSync(file, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (entry.name.startsWith("$") || entry.name.startsWith(".")) continue;
      if (entry.isDirectory() || entry.name.endsWith(".json"))
        visit(join(file, entry.name));
    }
  }
  visit(source);
  if (!tokens.size) throw Error("No tokens in " + source);
  return tokens;
}
