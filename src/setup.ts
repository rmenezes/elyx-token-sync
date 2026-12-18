import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { load } from "./source.js";
import type { Naming, NamingRule } from "./naming.js";
import { compile } from "./compiler.js";

export function discover(root: string) {
  for (const candidate of [
    "dtcg-tokens.zip",
    "tokens/sets",
    "tokens.json",
    "tokens",
    "sets",
  ]) {
    const path = join(root, candidate);
    if (
      existsSync(path) &&
      (path.endsWith(".zip") ||
        path.endsWith(".json") ||
        statSync(path).isDirectory())
    )
      return path;
  }
  if (existsSync(root)) {
    const files = readdirSync(root).filter((f) => f.endsWith(".tokens.json"));
    if (files.length === 1) return join(root, files[0]);
  }
  return join(root, "tokens");
}

import { sourceNaming } from "./naming.js";
export const presets = [
  "source",
  "component",
  "semantic",
  "category",
  "hierarchy",
] as const;
export function preset(id: string, keys: string[]): Naming {
  if (!presets.some((p) => p === id))
    throw Error("Choose a preset: " + presets.join(", "));
  if (id === "source") return sourceNaming();
  const root = keys[0]?.split(".")[0];
  const prefix =
    root &&
    keys.every((k) => k.startsWith(root + ".") && k.split(".").length >= 3) &&
    !["component", "semantic", "core"].includes(root) &&
    /^[\w-]+$/.test(root)
      ? root + "."
      : "";
  const rules: NamingRule[] = [];
  function add(match: string, group: string, member: string, type?: string) {
    rules.push({ match: prefix + match, group, member, type });
  }
  if (id === "component") {
    add("component.icon.**", "iconColor", "{1}", "color");
    add("component.*.**", "{1}", "{2}", "color");
    for (const part of ["spacing", "sizing"]) {
      add("component.*.*." + part + ".**", "{1}." + part, "{2}.{3}");
      add("component.*." + part + ".**", "{1}." + part, "{2}");
    }
    add("component.*.**", "{1}.{type}", "{2}");
  }
  if (id === "semantic" || id === "component") {
    add("semantic.color.text.**", "textColor", "{1}");
    add("semantic.color.*.**", "{1}", "{2}");
    add("semantic.*.**", "semantic.{1}.{type}", "{2}");
  }
  if (id === "semantic" || id === "category") add("**", "{type}Tokens", "{1}");
  else add("*.**", "{1}.{type}", "{2}");
  rules.push({ match: "**", group: "{type}Tokens", member: "{1}" });
  return {
    casing: "camel",
    words: { bg: "background", fg: "foreground" },
    rules,
  };
}

export async function wizard(source: string, output: string, rem: number) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const path =
      (await rl.question("Token source [" + source + "]: ")) || source;
    const tokens = load(path);
    const destination =
      (await rl.question("Elyx directory [" + output + "]: ")) || output;
    console.log(tokens.size + " tokens found. Choose a naming scheme.");
    const choices = ["auto", ...presets];
    for (const [i, id] of choices.entries()) {
      try {
        let example = "",
          semanticExample = "";
        compile(
          tokens,
          rem,
          id === "auto" ? undefined : preset(id, [...tokens.keys()]),
          (row) => {
            if (!semanticExample && row.source.split(".").includes("semantic"))
              semanticExample = row.source + " → " + row.elyx;
            if (!example) example = row.source + " → " + row.elyx;
          },
        );
        console.log(
          i +
            1 +
            ". " +
            id +
            "   " +
            ((id === "semantic" && semanticExample) || example),
        );
      } catch (error) {
        console.log(i + 1 + ". " + id + "   " + String(error));
      }
    }
    const id = choices[Number((await rl.question("Scheme [1]: ")) || 1) - 1];
    if (!id) throw Error("Invalid scheme number");
    if (
      !/^y(es)?$/i.test(
        await rl.question("Create elyx-token-sync.json? [y/N] "),
      )
    )
      return;
    return { source: path, output: destination, preset: id };
  } finally {
    rl.close();
  }
}
