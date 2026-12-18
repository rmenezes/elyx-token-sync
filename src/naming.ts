export type NamingRule = {
  match: string;
  type?: string;
  group: string;
  member: string;
};
export type Naming = {
  rules: NamingRule[];
  words?: Record<string, string>;
  casing?: "camel" | "kebab" | "source";
};
const identifier = /^[A-Za-z][A-Za-z0-9_-]*$/;
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function createNamer(naming: Naming) {
  if (!record(naming) || !Array.isArray(naming.rules) || !naming.rules.length)
    throw Error("naming.rules must be a nonempty array");
  if (
    Object.keys(naming).some(
      (key) => !["rules", "words", "casing"].includes(key),
    )
  )
    throw Error("Unknown naming option");
  if (
    naming.casing !== undefined &&
    !["camel", "kebab", "source"].includes(naming.casing)
  )
    throw Error("Expected camel, kebab or source for naming.casing");
  const words = naming.words ?? {};
  if (!record(words) || Object.values(words).some((v) => typeof v !== "string"))
    throw Error("naming.words must map segments to strings");
  const rules = naming.rules.map((rule, index) => {
    const invalid = () => Error("Invalid naming rule " + (index + 1));
    if (
      !record(rule) ||
      (["match", "group", "member"] as const).some(
        (k) => typeof rule[k] !== "string" || !rule[k],
      ) ||
      Object.keys(rule).some(
        (k) => !["match", "group", "member", "type"].includes(k),
      ) ||
      (rule.type !== undefined && typeof rule.type !== "string")
    )
      throw invalid();
    const pattern = rule.match.split(".");
    if (
      pattern.some(
        (p, i) =>
          !p ||
          (p.includes("*") &&
            p !== "*" &&
            !(p === "**" && i === pattern.length - 1)),
      )
    )
      throw invalid();
    const count = pattern.filter((s) => s.startsWith("*")).length;
    for (const template of [rule.group, rule.member]) {
      const rest = template.replace(/\{(type|[1-9]\d*)\}/g, (_, id) => {
        if (Number(id) > count) throw invalid();
        return "x";
      });
      if (!/^[\w .-]+$/.test(rest)) throw invalid();
    }
    return { ...rule, pattern };
  });
  function format(value: string) {
    if (naming.casing === "source") {
      const symbol = value
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^(?=[^A-Za-z])/, "n");
      if (!identifier.test(symbol))
        throw Error("Invalid source identifier for " + value);
      return ["text", "icon"].includes(symbol) ? symbol + "_" : symbol;
    }
    const parts = value
      .split(/(?<=[a-z0-9])(?=[A-Z])|[. _-]+/)
      .filter(Boolean)
      .flatMap((part) => {
        const key = part[0].toLowerCase() + part.slice(1);
        return (Object.hasOwn(words, key) ? words[key] : part).split(
          /(?<=[a-z0-9])(?=[A-Z])|[ _-]+/,
        );
      })
      .filter(Boolean);
    const text = parts
      .map((s, i) =>
        i && naming.casing !== "kebab"
          ? s[0].toUpperCase() + s.slice(1)
          : s[0].toLowerCase() + s.slice(1),
      )
      .join(naming.casing === "kebab" ? "-" : "");
    const result = text.replace(/^(?=\d)/, "n");
    if (!identifier.test(result))
      throw Error("Invalid generated identifier for " + value);
    return result;
  }
  return (path: string[], type: string) => {
    for (const { pattern, group, member, type: filter } of rules) {
      if (filter && filter !== type) continue;
      if (
        pattern.at(-1) === "**"
          ? path.length < pattern.length
          : path.length !== pattern.length
      )
        continue;
      const captures: string[] = [];
      if (
        !pattern.every((p, i) => {
          if (p === "*" || p === "**") {
            captures.push(p === "*" ? path[i] : path.slice(i).join("."));
            return true;
          }
          return p === path[i];
        })
      )
        continue;
      const expand = (template: string) =>
        format(
          template.replace(/\{(type|\d+)\}/g, (_, id) =>
            id === "type" ? type : captures[Number(id) - 1],
          ),
        );
      return { group: expand(group), member: expand(member) };
    }
    throw Error("No naming rule for " + path.join(".") + " (" + type + ")");
  };
}

export function sourceNaming(): Naming {
  return {
    casing: "source",
    rules: [
      { match: "*.**", group: "{1}", member: "{2}" },
      { match: "**", group: "root", member: "{1}" },
    ],
  };
}
