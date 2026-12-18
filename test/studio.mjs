import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "../dist/source.js";
test("Studio pairs modes, preserves original paths and follows aliases in each mode", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mode = (n) =>
    strToU8(
      JSON.stringify({
        scale: {
          $type: "dimension",
          $root: { $value: { value: n, unit: "px" } },
        },
        button: { gap: { $type: "dimension", $value: "{scale}" } },
      }),
    );
  const file = join(dir, "dtcg-tokens.zip");
  writeFileSync(file, zipSync({ "mode/light.json": mode(4) }));
  assert.throws(() => load(file), /DTCG ZIP/);
  writeFileSync(
    file,
    zipSync({ "mode/light.json": mode(4), "mode/dark.json": mode(8) }),
  );
  writeFileSync(
    join(dir, "tokens.zip"),
    zipSync({ "component/button.json": mode(4) }),
  );
  assert.equal(load(file).size, 4);
  const tokens = load(dir);
  assert.equal(tokens.get("scale.dark").value, 8);
  assert.equal(tokens.get("button.gap.light").value, "{scale.light}");
  assert.equal(tokens.get("button.gap.dark").studio.path, "button.gap");
  assert.equal(tokens.get("button.gap.dark").studio.set, "component/button");
});
import { compile } from "../dist/compiler.js";
import { sourceNaming } from "../dist/naming.js";
test("source naming keeps segment order, spelling, aliases and both modes", () => {
  const tokens = new Map();
  for (const mode of ["light", "dark"]) {
    for (const [path, value] of [
      ["brand.400", "#ffffff"],
      ["button.primary.bg", "{brand.400." + mode + "}"],
      ["button.primary.fg", "{button.primary.bg." + mode + "}"],
    ]) {
      tokens.set(path + "." + mode, {
        value,
        type: "color",
        studio: { path, mode },
      });
    }
  }
  const rows = [];
  const library = compile(tokens, 16, undefined, (row) => rows.push(row));
  assert.equal(rows.filter((r) => r.elyx === "button.primary-bg").length, 2);
  assert.match(library.base, /primary-fg: primary-bg/);
  assert.match(library.dark, /primary-bg: ::brandDark.n400/);
  tokens.set("button.primary-bg.light", {
    type: "color",
    value: "#fff",
    studio: { mode: "light", path: "button.primary-bg" },
  });
  assert.throws(
    () => compile(tokens, 16, sourceNaming()),
    /collision|duplicate/i,
  );
});
