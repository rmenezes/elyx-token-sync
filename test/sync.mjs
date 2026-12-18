import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, generate } from "../dist/index.js";

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "elyx-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const source = join(dir, "input.json"),
    output = join(dir, "library");
  return {
    source,
    output,
    dir,
    save: (data) => writeFileSync(source, JSON.stringify(data)),
  };
}
test("aliases and theme switching through a path dependency", (t) => {
  const c = setup(t);
  c.save({
    white: { type: "color", value: "#ffffff" },
    surface: {
      light: { type: "color", value: "{white}" },
      dark: { type: "color", value: "#112233" },
    },
  });
  assert.equal(build(c), 3);
  const cli = (...args) =>
    execFileSync("elyx", args, { cwd: c.dir, encoding: "utf8" });
  writeFileSync(
    join(c.dir, "elyx.json"),
    JSON.stringify({ dependencies: { lib: "path:./library" } }),
  );
  cli("deps", "fetch");
  for (const [mode, rgb] of [
    ["light", "255 255 255"],
    ["dark", "17 34 51"],
  ]) {
    writeFileSync(
      join(c.dir, "card.elyx"),
      `import "@lib/tokens.elyx" as lib
 @with-context(appearance=${mode})
 file {}
 card = frame { width: 10px, height: 10px, fill: lib.dsColorTheme.t-surface }`,
    );
    cli("normalize", "-w", "card.elyx");
    assert.ok(cli("tree", "card.elyx").includes("rgb(" + rgb + " / 1)"));
  }
  c.save({ space: { $type: "dimension", $value: { value: 1, unit: "rem" } } });
  build(c);
  assert.equal(existsSync(join(c.output, "tokens/dark.elyx")), false);
  assert.match(
    readFileSync(join(c.output, "tokens/tokens.elyx"), "utf8"),
    /t-space: 16/,
  );
});
test("protect hand-written files and reject broken references", (t) => {
  const c = setup(t);
  c.save({ x: { type: "color", value: "{missing}" } });
  assert.throws(() => build(c), /Unknown reference/);
  c.save({ x: { type: "number", value: 1 } });
  build(c);
  const path = join(c.output, "tokens/tokens.elyx");
  writeFileSync(path, "manual");
  assert.throws(() => build(c), /Refusing/);
  assert.equal(readFileSync(path, "utf8"), "manual");
});
test("reject name collisions", (t) => {
  const c = setup(t);
  c.save({ "a-b": { $value: 1 }, a: { b: { $value: 2 } } });
  assert.throws(() => generate(c.source), /Duplicate name/);
});

test("tiered sets use native context columns and compact references", (t) => {
  const c = setup(t);
  const color = (value) => ({ type: "color", value });
  const modes = ["light", "dark", "editorGraph"];
  c.save({
    example: {
      core: {
        color: Object.fromEntries(
          modes.map((mode, i) => [
            mode,
            { surface: color(["#fff", "#222", "#333"][i]) },
          ]),
        ),
      },
      semantic: {
        color: {
          surface: Object.fromEntries(
            modes.map((mode) => [
              mode,
              color("{example.core.color." + mode + ".surface}"),
            ]),
          ),
        },
      },
    },
  });
  assert.equal(build(c), 6);
  const path = join(c.output, "tokens/tokens.elyx");
  const rows = JSON.parse(
    execFileSync("elyx", ["tokens", path], { encoding: "utf8" }),
  ).tokens;
  const roles = rows.filter((row) => row.rootScope[0] === "semanticColor");
  assert.equal(roles.length, 3);
  assert.ok(
    roles.every(
      (row) => row.name === "surface" && row.alias.name === "surface",
    ),
  );
  assert.ok(roles.some((row) => row.context.theme === "editorGraph"));
  assert.ok(roles.some((row) => row.context.appearance === "dark"));
});

test("project rules rename arbitrary paths and preserve aliases through contexts", (t) => {
  const c = setup(t);
  const color = (value) => ({ type: "color", value });
  c.save({
    roles: { bg: { light: color("#fff"), dark: color("#111") } },
    widgets: {
      card: {
        hoverBg: {
          light: color("{roles.bg.light}"),
          dark: color("{roles.bg.dark}"),
        },
      },
    },
  });
  const naming = {
    words: { bg: "background" },
    rules: [
      { match: "widgets.*.**", type: "color", group: "{1}", member: "{2}" },
      { match: "roles.*", group: "surface", member: "{1}" },
      { match: "**", group: "other", member: "{1}" },
    ],
  };
  assert.equal(build({ ...c, naming }), 4);
  const rows = JSON.parse(
    execFileSync("elyx", ["tokens", join(c.output, "tokens/tokens.elyx")], {
      encoding: "utf8",
    }),
  ).tokens;
  const card = rows.filter((r) => r.rootScope[0] === "card");
  assert.equal(card.length, 2);
  assert.ok(
    card.every(
      (r) => r.name === "hoverBackground" && r.alias.name === "background",
    ),
  );
  assert.match(
    generate(c.source, 16, { ...naming, casing: "kebab" }).base,
    /hover-background/,
  );
});
test("rule errors identify missing captures, uncovered paths and collisions", (t) => {
  const c = setup(t);
  c.save({ a: { type: "number", value: 1 }, b: { type: "number", value: 2 } });
  const run = (match, member) =>
    generate(c.source, 16, { rules: [{ match, group: "size", member }] });
  assert.throws(() => run("*", "{2}"), /Invalid naming rule 1/);
  assert.throws(() => run("a", "only"), /No naming rule for b/);
  assert.throws(() => run("*", "same"), /size.same for a and b/);
});
