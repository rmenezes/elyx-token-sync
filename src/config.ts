import { discover, preset } from "./setup.js";
import { load } from "./source.js";
import { compile } from "./compiler.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative, sep } from "node:path";
import { validateRem, type Options } from "./model.js";
export type Flags = {
  config?: string;
  preset?: string;
  source?: string;
  output?: string;
  rem?: string;
};
export function configure(flags: Flags, init = false) {
  const path = resolve(flags.config ?? "elyx-token-sync.json");
  const root = dirname(path);
  let saved: Partial<Options> = {};
  if (!init && (flags.config || existsSync(path))) {
    try {
      saved = JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      throw Error("Cannot read " + path + ": " + String(e));
    }
    if (!saved || typeof saved !== "object" || Array.isArray(saved))
      throw Error("Expected a JSON object in " + path);
    for (const key of Object.keys(saved))
      if (!["source", "output", "rem", "naming"].includes(key))
        throw Error("Unknown setting " + key + " in " + path);
  }
  function location(key: "source" | "output", fallback: string) {
    const value = flags[key] ?? saved[key] ?? fallback;
    if (typeof value !== "string" || !value.trim())
      throw Error("Invalid " + key + " path");
    return resolve(flags[key] === undefined ? root : process.cwd(), value);
  }
  let source = location(
    "source",
    flags.source || saved.source ? "tokens" : discover(root),
  );
  if (
    existsSync(resolve(source, "$themes.json")) &&
    existsSync(resolve(source, "sets"))
  )
    source = resolve(source, "sets");
  const output = location("output", "design-system");
  const rem = flags.rem === undefined ? (saved.rem ?? 16) : Number(flags.rem);
  validateRem(rem);
  if (output === source || output.startsWith(source + sep))
    throw Error("Choose an output outside the source directory.");
  let naming = saved.naming;
  if (flags.preset) {
    const tokens = load(source);
    naming =
      flags.preset === "auto"
        ? undefined
        : preset(flags.preset, [...tokens.keys()]);
    compile(tokens, rem, naming);
  }
  if (init) {
    if (existsSync(path)) throw Error("Configuration already exists: " + path);
    writeFileSync(
      path,
      JSON.stringify(
        {
          source: relative(root, source) || ".",
          output: relative(root, output) || ".",
          rem,
          naming,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  }
  return { source, output, rem, path, naming };
}
