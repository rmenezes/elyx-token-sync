import type { Mapping } from "./model.js";
import { sourceNaming, createNamer, type Naming } from "./naming.js";
import type { Token } from "./model.js";
import { literal } from "./literal.js";
import { serialize, type Groups } from "./serialize.js";

const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const identifier = (s: string) =>
  s.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^(?=[^a-zA-Z])/, "n");
const reference = (value: unknown) =>
  typeof value === "string" ? /^\{([^{}]+)\}$/.exec(value)?.[1] : undefined;
type Mode = "base" | "dark" | "editorGraph";
type Address = { mode: Mode; group: string; member: string };

export function tiered(
  tokens: ReadonlyMap<string, Token>,
  rem: number,
  naming?: Naming,
  emit?: (mapping: Mapping) => void,
) {
  const root = tokens.keys().next().value?.split(".")[0];
  const scheme =
    naming ??
    (tokens.values().next().value?.studio ? sourceNaming() : undefined);
  const rename = scheme ? createNamer(scheme) : undefined;
  function fieldAddress(address: Address, field: string) {
    if (!field) return address;
    return scheme?.casing === "source"
      ? {
          ...address,
          member:
            address.member + "-" + field[0].toLowerCase() + field.slice(1),
        }
      : { ...address, group: address.group + field };
  }
  if (
    !rename &&
    (!root ||
      ![...tokens.keys()].every(
        (key) =>
          key.startsWith(root + ".") &&
          /^[^.]+\.(core|semantic|component)\.[^.]+\..+/.test(key),
      ))
  )
    return;
  const addresses = new Map<string, Address>();
  for (const [key, token] of tokens) {
    const path = key.split(".");
    const index = token.studio
      ? path.length - 1
      : path.findIndex(
          (part, i) =>
            ["light", "dark", "editorGraph"].includes(part) &&
            ["light", "dark"].every(
              (mode) =>
                tokens.get(path.map((v, j) => (j === i ? mode : v)).join("."))
                  ?.type === token.type,
            ),
        );
    let mode: Mode = "base";
    if (index >= 0) {
      const [choice] = path.splice(index, 1);
      if (choice === "dark" || choice === "editorGraph") mode = choice;
    }
    if (rename) {
      addresses.set(key, { mode, ...rename(path, token.type) });
      continue;
    }
    const [, tier, category, ...parts] = path;
    if (category === "font" && parts.length > 1) parts.shift();
    const group =
      category === "font" && tier !== "component"
        ? tier + upper(token.type)
        : tier === "component"
          ? category + upper(token.type)
          : tier +
            upper(category) +
            (category === "font" || category === "motion"
              ? upper(token.type)
              : "");
    addresses.set(key, {
      mode,
      group: identifier(group),
      member: identifier(parts.join("-") || "value"),
    });
  }
  const owners = new Map<string, string>();
  for (const [key, { group, member, mode }] of addresses) {
    const id = mode + ":" + group + "." + member;
    const previous = owners.get(id);
    if (previous)
      throw Error("Duplicate name " + id + " for " + previous + " and " + key);
    owners.set(id, key);
  }
  const tables: Record<Mode, Groups> = {
    base: new Map(),
    dark: new Map(),
    editorGraph: new Map(),
  };
  function add(
    source: string,
    { mode, group, member }: Address,
    value: string,
  ) {
    const table = tables[mode];
    if (!table.has(group)) table.set(group, new Map());
    const row = table.get(group)!;
    if (row.has(member)) throw Error("Duplicate name " + group + "." + member);
    row.set(member, value);
    emit?.({
      source,
      type: tokens.get(source)!.type,
      elyx: group + "." + member,
      context:
        mode === "base"
          ? "base"
          : mode === "dark"
            ? "appearance=dark"
            : "theme=editorGraph",
    });
  }
  function link(key: string, from: Address, field = "") {
    const target = addresses.get(key);
    if (!target) throw Error("Unknown reference " + key);
    if (target.mode !== "base" && target.mode !== from.mode)
      throw Error("Cross-appearance reference " + key);
    const { group, member } = fieldAddress(target, field);
    if (target.mode === from.mode && group === from.group) return member;
    const scope =
      target.mode === "base"
        ? (from.mode === "base" ? "" : "base.") + group
        : group + upper(target.mode);
    return (rename ? "::" : "") + scope + "." + member;
  }
  function fields(
    key: string,
    seen = new Set<string>(),
  ): Record<string, unknown> {
    if (seen.has(key)) throw Error("Cycle at " + key);
    const value = tokens.get(key)?.value;
    const source = reference(value);
    if (source) return fields(source, seen.add(key));
    if (!value || typeof value !== "object")
      throw Error("Invalid typography " + key);
    return value as Record<string, unknown>;
  }
  for (const [key, token] of [...tokens].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const address = addresses.get(key)!;
    const target = reference(token.value);
    if (token.type === "shadow") {
      const fields = ["X", "Y", "Blur", "Spread", "Color"];
      const match =
        typeof token.value === "string" &&
        /^(-?[.\d]+)(?:px)? (-?[.\d]+)(?:px)? ([.\d]+)(?:px)?(?: (-?[.\d]+)(?:px)?)? (rgba?\(.+\)|#[a-fA-F0-9]+)$/.exec(
          token.value,
        );
      if (!target && !match) throw Error("Unsupported shadow " + key);
      fields.forEach((suffix, i) => {
        const dest = fieldAddress(address, suffix);
        add(
          key,
          dest,
          target
            ? link(target, dest, suffix)
            : literal(
                {
                  type: suffix === "Color" ? "color" : "dimension",
                  value: (match || null)?.[i + 1] ?? "0",
                },
                rem,
              ),
        );
      });
      continue;
    }
    if (
      token.type === "fontFamily" &&
      !target &&
      typeof token.value === "string"
    ) {
      add(
        key,
        address,
        JSON.stringify(
          token.value
            .split(",")[0]
            .trim()
            .replace(/^['"]|['"]$/g, ""),
        ),
      );
      continue;
    }
    if (token.type !== "typography") {
      add(key, address, target ? link(target, address) : literal(token, rem));
      continue;
    }
    for (const [field, value] of Object.entries(fields(key))) {
      const suffix = upper(field);
      const dest = fieldAddress(address, suffix);
      const ref = reference(value);
      add(
        key,
        dest,
        target
          ? link(target, dest, suffix)
          : ref
            ? link(ref, dest)
            : literal({ type: field, value }, rem),
      );
    }
  }
  return serialize(tables.base, tables.dark, tokens.size, tables.editorGraph);
}
