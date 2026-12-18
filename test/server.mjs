import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { serve } from "../dist/server.js";

test("local preview checks origin, refuses stale output and publishes only on request", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "sync-web-"));
  const source = join(root, "data.json"),
    output = join(root, "library");
  const save = (value) =>
    writeFileSync(
      source,
      JSON.stringify({ space: { type: "dimension", value } }),
    );
  save("4px");
  let url;
  const server = serve(
    { source, output, path: join(root, "config.json") },
    "",
    "",
    false,
    (link) => (url = link),
  );
  t.after(() => {
    server.close();
    rmSync(root, { force: true, recursive: true });
  });
  await once(server, "listening");
  const origin = new URL(url).origin;
  const send = (path, revision, from = origin) =>
    fetch(url + path, {
      method: "POST",
      headers: { origin: from, "Content-Type": "application/json" },
      body: JSON.stringify({ scheme: "project", revision }),
    });
  assert.equal((await send("review", null, "https://example.org")).status, 403);
  const first = await (await send("review")).json();
  assert.equal(first.rows.length, 1);
  save("8px");
  assert.equal((await send("export", first.revision)).status, 400);
  assert.equal(existsSync(output), false);
  const second = await (await send("review")).json();
  assert.equal((await send("export", second.revision)).status, 200);
  assert.ok(existsSync(join(output, "tokens/tokens.elyx")));
});
