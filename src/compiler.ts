import type { Mapping } from "./model.js";
import { type Naming } from "./naming.js";
import { tiered } from "./tiers.js";
import { serialize } from "./serialize.js";
import { literal } from "./literal.js";
import { validateRem, type Token } from "./model.js";
const alias = /^\{([^{}]+)\}$/;
const name = (key: string) => "t-" + key.replace(/[^a-zA-Z0-9_-]+/g, "-");
export function compile(
  tokens: ReadonlyMap<string, Token>,
  rem: number,
  naming?: Naming,
  emit?: (mapping: Mapping) => void,
) {
  validateRem(rem);
  const native = tiered(tokens, rem, naming, emit);
  if (native) return native;
  const groups = new Map<string, Map<string, string>>();
  const variants = new Map<string, Map<string, string>>();
  const group = (type: string) => "ds" + type[0].toUpperCase() + type.slice(1);
  function add(
    source: string,
    groupName: string,
    member: string,
    value: string,
    dest = groups,
  ) {
    if (!/^[a-zA-Z][\w-]*$/.test(groupName))
      throw Error("Invalid group " + groupName);
    if (!dest.has(groupName)) dest.set(groupName, new Map());
    const members = dest.get(groupName)!;
    if (members.has(member))
      throw Error("Duplicate name " + groupName + "." + member);
    members.set(member, value);
    emit?.({
      source,
      type: tokens.get(source)!.type,
      elyx: groupName + "." + member,
      context: dest === groups ? "base" : "appearance=dark",
    });
  }
  function ref(key: string, groupName: string) {
    const token = tokens.get(key);
    if (!token) throw Error("Unknown reference " + key);
    const target = group(token.type);
    return (target === groupName ? "" : target + ".") + name(key);
  }
  function fields(
    key: string,
    seen = new Set<string>(),
  ): Record<string, unknown> {
    if (seen.has(key)) throw Error("Cycle at " + key);
    const value = tokens.get(key)?.value;
    if (typeof value === "string" && alias.test(value))
      return fields(value.slice(1, -1), seen.add(key));
    if (!value || typeof value !== "object")
      throw Error("Invalid typography " + key);
    return value as Record<string, unknown>;
  }
  for (const [key, token] of [...tokens].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const groupName = group(token.type),
      member = name(key);
    const target =
      typeof token.value === "string"
        ? alias.exec(token.value)?.[1]
        : undefined;
    if (token.type === "typography") {
      for (const [field, value] of Object.entries(fields(key))) {
        const fieldGroup = groupName + name(field).slice(2);
        const link =
          typeof value === "string" ? alias.exec(value)?.[1] : undefined;
        add(
          key,
          fieldGroup,
          member,
          target
            ? name(target)
            : link
              ? ref(link, fieldGroup)
              : literal({ type: field, value }, rem),
        );
      }
    } else
      add(
        key,
        groupName,
        member,
        target ? ref(target, groupName) : literal(token, rem),
      );
    if (key.endsWith(".light") && token.type !== "typography") {
      const root = key.slice(0, -6),
        dark = root + ".dark";
      if (tokens.get(dark)?.type === token.type) {
        add(key, groupName + "Theme", name(root), groupName + "." + member);
        add(
          dark,
          groupName + "Theme",
          name(root),
          "base." + groupName + "." + name(dark),
          variants,
        );
      }
    }
  }
  return serialize(groups, variants, tokens.size);
}
