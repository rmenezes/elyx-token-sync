import { unzipSync } from "fflate";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Token } from "./model.js";

type Item = { type: string; value: any; description?: string };
function flatten(document: unknown) {
  const entries = new Map<string, Item>();
  function visit(node: any, path: string[], parent?: string) {
    const type = node.$type ?? parent;
    if ("$value" in node) {
      const key = path.join(".");
      if (entries.has(key) || !key || !type)
        throw Error("Invalid or duplicate Studio token " + key);
      entries.set(key, {
        type,
        value: node.$value,
        description: node.$description,
      });
    }
    for (const [name, child] of Object.entries(node)) {
      if (name === "$root") visit(child, path, type);
      else if (!name.startsWith("$") && child && typeof child === "object")
        visit(child, [...path, name], type);
    }
  }
  visit(document, []);
  return entries;
}
const ref = (v: unknown) =>
  typeof v === "string"
    ? /^\{([^{}]+)\}$/.exec(v)?.[1].replace(/\.\$root$/, "")
    : undefined;
function css(v: any): string {
  if (Array.isArray(v)) return v.map(css).join(" ");
  if (v && typeof v === "object") {
    if ("unit" in v) return String(v.value) + v.unit;
    if (["rgb", "srgb"].includes(v.colorSpace)) {
      const channels = v.components.map((x: number) =>
        Math.round(x * (v.colorSpace === "srgb" ? 255 : 1)),
      );
      return "rgba(" + [...channels, v.alpha ?? 1].join(",") + ")";
    }
    throw Error("Unsupported Studio value " + JSON.stringify(v));
  }
  return String(v);
}
function archive(file: string, select: (name: string) => boolean) {
  let bytes = 0;
  const files = unzipSync(readFileSync(file), {
    filter(entry) {
      if (!select(entry.name)) return false;
      bytes += entry.originalSize;
      if (bytes > 64 * 1024 * 1024)
        throw Error("Studio archive exceeds 64 MB of token JSON");
      return true;
    },
  });
  return Object.entries(files).map(
    ([name, value]) =>
      [name, JSON.parse(new TextDecoder().decode(value))] as const,
  );
}
export function studioModes(folder: string) {
  const file = (mode: string) => join(folder, "mode", mode + ".json");
  const zipped = folder.endsWith(".zip");
  const zip = zipped ? folder : join(folder, "dtcg-tokens.zip");
  const docs = new Map<string, unknown>();
  const sets = new Map<string, string>();
  if (existsSync(zip)) {
    for (const [name, doc] of archive(zip, (name) =>
      /^mode\/(light|dark)\.json$/.test(name),
    ))
      docs.set(name.slice(5, -5), doc);
    if (docs.size !== 2)
      throw Error(
        "Choose the DTCG ZIP with mode/light.json and mode/dark.json from Tokens Studio.",
      );
    const raw = join(folder, "tokens.zip");
    if (!zipped && existsSync(raw)) {
      for (const [name, doc] of archive(
        raw,
        (name) => !name.startsWith("$") && name.endsWith(".json"),
      )) {
        for (const key of flatten(doc).keys())
          sets.set(
            key,
            name.startsWith("theme/") ? "theme/appearance" : name.slice(0, -5),
          );
      }
    }
  } else {
    if (!existsSync(file("light")) || !existsSync(file("dark"))) return;
    for (const mode of ["light", "dark"])
      docs.set(mode, JSON.parse(readFileSync(file(mode), "utf8")));
  }
  const tokens = new Map<string, Token>();
  for (const mode of ["light", "dark"] as const) {
    const entries = flatten(docs.get(mode));
    function dereference(path: string, seen = new Set<string>()): any {
      if (seen.has(path)) throw Error("Cycle at " + path);
      seen.add(path);
      const item = entries.get(path);
      if (!item) {
        const parts = path.split("."),
          field = parts.pop()!;
        if (!parts.length) throw Error("Missing reference " + path);
        const parent = dereference(parts.join("."), seen);
        if (
          !parent ||
          typeof parent !== "object" ||
          !Object.hasOwn(parent, field)
        )
          throw Error("Unknown field " + path);
        return parent[field];
      }
      const target = ref(item.value);
      return target ? dereference(target, seen) : item.value;
    }
    function convert(value: any): any {
      const target = ref(value);
      if (target) {
        if (entries.has(target)) return "{" + target + "." + mode + "}";
        return convert(dereference(target));
      }
      if (typeof value === "number") return value;
      if (value?.unit === "px") return value.value;
      return css(value);
    }
    for (const [path, item] of entries) {
      function add(key: string, type: string, value: unknown) {
        const full = key + "." + mode;
        if (tokens.has(full)) throw Error("Duplicate Studio token " + full);
        tokens.set(full, {
          type,
          value,
          studio: {
            mode,
            path,
            set: sets.get(path),
            description: item.description,
          },
        });
      }
      const { type, value } = item;
      if (type === "shadow") {
        const layers = dereference(path);
        if (!Array.isArray(layers))
          throw Error("Expected shadow layers at " + path);
        const target = ref(value);
        layers.forEach((layer, i) => {
          for (const field of [
            "offsetX",
            "offsetY",
            "blur",
            "spread",
            "color",
            "inset",
          ]) {
            const suffix = ".layer" + (i + 1) + "." + field;
            const raw = layer[field] ?? (field === "inset" ? false : 0);
            add(
              path + suffix,
              field === "color"
                ? "color"
                : field === "inset"
                  ? "number"
                  : "dimension",
              target
                ? "{" + target + suffix + "." + mode + "}"
                : field === "inset"
                  ? Number(raw)
                  : convert(raw),
            );
          }
        });
      } else if (type === "typography" && !ref(value)) {
        add(
          path,
          type,
          Object.fromEntries(
            Object.entries(value).map(([field, v]) => [field, convert(v)]),
          ),
        );
      } else if (type === "cubicBezier" && Array.isArray(value)) {
        add(path, type, "cubic-bezier(" + value.join(", ") + ")");
      } else if (value?.unit === "%") {
        add(path, "percentage", css(value));
      } else add(path, type, convert(value));
    }
  }
  for (const [key, token] of tokens) {
    const other =
      key.slice(0, key.lastIndexOf(".")) +
      (token.studio?.mode === "dark" ? ".light" : ".dark");
    if (!tokens.has(other)) throw Error("Unpaired Studio path " + key);
  }
  return tokens;
}
