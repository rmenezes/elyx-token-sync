#!/usr/bin/env node
import { wizard } from "./setup.js";
import { serve } from "./server.js";
import { preview, formatPreview } from "./preview.js";
import { Command } from "commander";
import { watchSource } from "./watch.js";
import { existsSync, readFileSync } from "node:fs";
import { configure, type Flags } from "./config.js";
import { build, check } from "./index.js";
const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const program = new Command()
  .name("elyx-token-sync")
  .description("Turn Tokens Studio JSON into a validated Elyx library.")
  .version(version)
  .showHelpAfterError("Run elyx-token-sync --help for usage.")
  .addHelpText(
    "after",
    `
Examples:
  elyx-token-sync init -s tokens/sets -o design-system
  elyx-token-sync preview --open
  elyx-token-sync preview --filter button
  elyx-token-sync build
  elyx-token-sync check --json
  elyx-token-sync watch`,
  );
function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
function command(name: string, description: string) {
  return program
    .command(name)
    .description(description)
    .argument("[source]")
    .argument("[output]")
    .option("-s, --source <path>", "Token JSON file or directory")
    .option("-o, --output <dir>", "Generated Elyx project")
    .option(
      "-c, --config <file>",
      "Configuration file (default: elyx-token-sync.json)",
    )
    .option("--rem <number>", "Pixels per rem (default: 16)")
    .option("-q, --quiet", "Suppress success messages")
    .option("--json", "Print machine-readable results");
}
type Options = Flags & {
  open?: boolean;
  yes?: boolean;
  filter?: string;
  type?: string;
  offset?: string;
  limit?: string;
  all?: boolean;
  json?: boolean;
  quiet?: boolean;
};
async function execute(
  name: string,
  source: string | undefined,
  output: string | undefined,
  opts: Options,
) {
  function report(text: string, data: object) {
    if (opts.json) console.log(JSON.stringify(data));
    else if (!opts.quiet) console.log(text);
  }
  function fail(error: unknown) {
    console.error(
      opts.json
        ? JSON.stringify({ error: message(error) })
        : "error: " + message(error),
    );
  }
  try {
    if ((source && opts.source) || (output && opts.output))
      throw Error("Specify each path once, by flag or position.");
    if (
      name === "init" &&
      process.stdin.isTTY &&
      process.stdout.isTTY &&
      !opts.yes &&
      !opts.json &&
      !opts.quiet &&
      !opts.preset &&
      !source &&
      !output &&
      !opts.source &&
      !opts.output &&
      !opts.config
    ) {
      const defaults = configure({});
      const answer = await wizard(
        defaults.source,
        defaults.output,
        defaults.rem,
      );
      if (!answer) return;
      Object.assign(opts, answer);
    }
    const config = configure(
      { ...opts, source: source ?? opts.source, output: output ?? opts.output },
      name === "init",
    );
    if (name === "init")
      return report("Created " + config.path, { config: config.path });
    if (!existsSync(config.source))
      throw Error(
        "Source does not exist: " +
          config.source +
          ". Set --source or edit " +
          config.path,
      );
    if (name === "preview") {
      if (opts.open) {
        if (opts.json || opts.offset || opts.limit || opts.all)
          throw Error("Use --open without terminal pagination or JSON flags");
        return void serve(config, opts.filter, opts.type);
      }
      if (opts.all && opts.limit !== undefined)
        throw Error("Choose --all or --limit");
      const result = preview({
        ...config,
        filter: opts.filter,
        type: opts.type,
        offset: Number(opts.offset ?? 0),
        limit:
          opts.limit !== undefined
            ? Number(opts.limit)
            : opts.all || opts.json
              ? undefined
              : 20,
      });
      report(opts.json || opts.quiet ? "" : formatPreview(result), result);
      return;
    }
    if (name === "check") {
      const result = check(config);
      if (result.changes.length) {
        process.exitCode = 1;
        if (opts.json) report("", result);
        else
          console.error(
            "Out of date: " +
              result.changes.join(", ") +
              ". Run elyx-token-sync build.",
          );
      } else report(result.count + " tokens up to date", result);
      return;
    }
    function rebuild() {
      const count = build(config);
      report(count + " tokens validated → " + config.output, {
        count,
        output: config.output,
      });
    }
    if (name === "build") return rebuild();
    watchSource(
      config.source,
      rebuild,
      () => report("Watching " + config.source, { watching: config.source }),
      fail,
    );
  } catch (error) {
    fail(error);
    process.exitCode = 2;
  }
}
program
  .command("preview")
  .description("Compare original and Elyx names without writing files")
  .argument("[source]")
  .option("-s, --source <path>", "Token JSON file or directory")
  .option("-c, --config <file>", "Naming and source configuration")
  .option("--open", "Explore tokens in a local browser")
  .option(
    "--preset <scheme>",
    "auto, source, component, semantic, category or hierarchy",
  )
  .option("-f, --filter <text>", "Search either name, ignoring case")
  .option("-t, --type <type>", "Match an exact source type")
  .option(
    "-l, --limit <count>",
    "Rows per page (default: 20, unlimited for JSON)",
  )
  .option("--offset <count>", "Skip matching rows")
  .option("--all", "Show every matching row")
  .option("--json", "Print structured mappings")
  .action((source, opts) => execute("preview", source, undefined, opts));
for (const [name, description] of Object.entries({
  init: "Create a config without overwriting one",
  build: "Generate and validate the library",
  check: "Check for stale output without writing",
  watch: "Rebuild on local JSON changes",
})) {
  const cmd = command(name, description);
  if (name === "init") cmd.option("-y, --yes", "Use defaults without prompts");
  cmd.option(
    "--preset <scheme>",
    "auto, source, component, semantic, category or hierarchy",
  );
  cmd.action((source, output, opts) => execute(name, source, output, opts));
}
if (process.argv.length === 2) program.outputHelp();
else await program.parseAsync();
