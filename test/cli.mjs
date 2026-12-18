import { realpathSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
  renameSync,
  readFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { createInterface } from "node:readline";
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const token = (value) =>
  JSON.stringify({ space: { type: "dimension", value } });
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), "sync-cli-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
  return { cwd, run };
}
test("help, version and invalid arguments never need configuration", (t) => {
  const { cwd, run } = setup(t);
  writeFileSync(join(cwd, "elyx-token-sync.json"), "{");
  assert.match(run("--help").stdout, /check/);
  assert.match(run("--version").stdout, /^\d+\.\d+\.\d+/);
  assert.match(run("build", "--help").stdout, /--source/);
  assert.match(run("buid").stderr, /Did you mean build/);
  assert.match(run("build", "a", "b", "c").stderr, /too many arguments/);
  assert.equal(run("build").status, 2);
});
test("config-relative paths, dry checks and quiet builds", (t) => {
  const { cwd, run } = setup(t);
  mkdirSync(join(cwd, "nested"));
  writeFileSync(join(cwd, "input.json"), token("1rem"));
  const config = ["-c", "nested/config.json"];
  const result = run(
    "init",
    ...config,
    "-s",
    "input.json",
    "-o",
    "lib",
    "--rem",
    "20",
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(run("init", ...config).status, 2);
  const stale = run("check", ...config, "--json");
  assert.equal(stale.status, 1);
  assert.ok(JSON.parse(stale.stdout).changes.includes("tokens/tokens.elyx"));
  assert.equal(existsSync(join(cwd, "lib")), false);
  const build = run("build", ...config, "-q");
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stdout, "");
  assert.match(
    readFileSync(join(cwd, "lib/tokens/tokens.elyx"), "utf8"),
    /t-space: 20/,
  );
  assert.equal(run("check", ...config).status, 0);
  assert.equal(run("check", ...config, "--rem", "12").status, 1);
  assert.equal(run("build", ...config, "--rem", "0").status, 2);
});
test(
  "watch survives atomic file replacement and stops on SIGTERM",
  { timeout: 15000 },
  async (t) => {
    const { cwd } = setup(t);
    const input = join(cwd, "input.json");
    writeFileSync(input, token("1px"));
    const child = spawn(
      process.execPath,
      [cli, "watch", "input.json", "lib", "--json"],
      { cwd },
    );
    t.after(() => child.kill("SIGKILL"));
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    const next = async () => JSON.parse((await lines.next()).value);
    assert.equal((await next()).count, 1);
    assert.equal((await next()).watching, realpathSync(input));
    for (const value of [20, 30]) {
      writeFileSync(input + ".tmp", token(value + "px"));
      renameSync(input + ".tmp", input);
      assert.equal((await next()).count, 1);
      assert.ok(
        readFileSync(join(cwd, "lib/tokens/tokens.elyx"), "utf8").includes(
          "t-space: " + value,
        ),
      );
    }
    const exit = once(child, "exit");
    child.kill("SIGTERM");
    assert.equal((await exit)[0], 0);
  },
);

test("preview filters either name, paginates after filtering and writes nothing", (t) => {
  const { cwd, run } = setup(t);
  writeFileSync(
    join(cwd, "source.json"),
    JSON.stringify({
      roles: {
        bg: {
          light: { type: "color", value: "#fff" },
          dark: { type: "color", value: "#000" },
        },
        padding: { type: "dimension", value: "8px" },
      },
    }),
  );
  writeFileSync(
    join(cwd, "elyx-token-sync.json"),
    JSON.stringify({
      source: "source.json",
      output: "unwritten",
      naming: {
        rules: [
          { match: "roles.bg", group: "surface", member: "canvas" },
          { match: "roles.*", group: "spacing", member: "{1}" },
        ],
      },
    }),
  );
  const result = run(
    "preview",
    "--json",
    "-f",
    "SURFACE",
    "--type",
    "color",
    "--offset",
    "1",
    "-l",
    "1",
  );
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.sources, 3);
  assert.equal(data.matched, 2);
  assert.deepEqual(data.rows, [
    {
      source: "roles.bg.light",
      elyx: "surface.canvas",
      type: "color",
      context: "base",
    },
  ]);
  assert.match(
    run("preview", "-f", "roles.padding").stdout,
    /roles.padding +spacing.padding/,
  );
  assert.match(run("preview", "-f", "missing").stdout, /No matches/);
  assert.equal(run("preview", "--limit", "0").status, 2);
  assert.equal(existsSync(join(cwd, "unwritten")), false);
});
test("flat preview reports both direct and contextual names and all composite fields", (t) => {
  const { cwd, run } = setup(t);
  writeFileSync(
    join(cwd, "source.json"),
    JSON.stringify({
      ink: {
        light: { type: "color", value: "#fff" },
        dark: { type: "color", value: "#000" },
      },
      title: { type: "typography", value: { fontSize: 20, lineHeight: 1.2 } },
    }),
  );
  const { rows } = JSON.parse(run("preview", "source.json", "--json").stdout);
  assert.equal(rows.length, 6);
  assert.equal(
    rows.find((r) => r.context === "appearance=dark").source,
    "ink.dark",
  );
  assert.equal(rows.filter((r) => r.source === "title").length, 2);
});

test("discovery prefers split sets over a duplicate snapshot and persists presets", (t) => {
  const { cwd, run } = setup(t);
  mkdirSync(join(cwd, "tokens/sets"), { recursive: true });
  const value = JSON.stringify({
    component: { button: { bg: { type: "color", value: "#fff" } } },
  });
  writeFileSync(join(cwd, "tokens/library.tokens.json"), value);
  writeFileSync(join(cwd, "tokens/sets/button.json"), value);
  writeFileSync(join(cwd, "tokens/$themes.json"), "[]");
  for (const id of ["component", "semantic", "category", "hierarchy"]) {
    const result = run("preview", "tokens", "--preset", id, "--json");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).sources, 1);
  }
  assert.equal(run("init", "--preset", "component").status, 0);
  assert.match(run("preview").stdout, /button.background/);
});
