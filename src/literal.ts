import type { Token } from "./model.js";
export function literal({ type, value: v }: Token, rem: number): string {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "object" && v && "unit" in v && "value" in v)
    return literal({ type, value: String(v.value) + v.unit }, rem);
  if (typeof v !== "string")
    throw Error("Unsupported " + type + " value " + JSON.stringify(v));
  if (type === "color") {
    if (v === "transparent") return "#00000000";
    if (/^#([a-f0-9]{6}|[a-f0-9]{8})$/i.test(v)) return v;
    if (/^#[a-f0-9]{3,4}$/i.test(v))
      return "#" + [...v.slice(1)].map((x) => x + x).join("");
    if (/^rgba?\([\d.,\s]+\)$/.test(v)) return v;
    throw Error("Unsupported color " + v);
  }
  if (["dimension", "fontSize", "duration"].includes(type)) {
    const match = /^(-?[\d.]+)(px|rem|ms|s)?$/.exec(v);
    if (!match || !Number.isFinite(+match[1]))
      throw Error("Unsupported dimension " + v);
    const unit = match[2];
    if (
      unit &&
      !(type === "duration" ? ["ms", "s"] : ["px", "rem"]).includes(unit)
    )
      throw Error("Invalid " + type + " unit: " + unit);
    return (
      String(+match[1] * (unit === "rem" ? rem : unit === "s" ? 1000 : 1)) +
      (type === "duration" ? "" : "px")
    );
  }
  return JSON.stringify(v);
}
