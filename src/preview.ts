import { compile } from "./compiler.js";
import { load } from "./source.js";
import type { Options, Mapping } from "./model.js";

export type PreviewOptions = Pick<Options, "source" | "naming" | "rem"> & {
  filter?: string;
  type?: string;
  limit?: number;
  offset?: number;
};

export function preview({
  source,
  naming,
  rem = 16,
  filter = "",
  type,
  limit,
  offset = 0,
}: PreviewOptions) {
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw Error("--offset must be a non-negative integer");
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw Error("--limit must be a positive integer");
  const tokens = load(source);
  const query = filter.replaceAll("/", ".").toLowerCase();
  const rows: Mapping[] = [];
  let total = 0,
    matched = 0;
  compile(tokens, rem, naming, (row) => {
    row = {
      ...row,
      source: tokens.get(row.source)?.studio?.path ?? row.source,
    };
    total++;
    if (type && type !== row.type) return;
    if (
      query &&
      ![row.source, row.elyx].some((value) =>
        value.toLowerCase().includes(query),
      )
    )
      return;
    if (matched++ < offset || (limit !== undefined && rows.length >= limit))
      return;
    rows.push(row);
  });
  return { sources: tokens.size, total, matched, offset, rows };
}

export function formatPreview({
  sources,
  total,
  matched,
  offset,
  rows,
}: ReturnType<typeof preview>) {
  const table = [
    ["Original token", "Elyx", "Context", "Type"],
    ...rows.map((row) => [row.source, row.elyx, row.context, row.type]),
  ];
  const widths = table[0].map((_, i) =>
    table.reduce((width, row) => Math.max(width, row[i].length), 0),
  );
  const lines = table.map((row) =>
    row
      .map((cell, i) => cell.padEnd(widths[i]))
      .join("  ")
      .trimEnd(),
  );
  const end = offset + rows.length;
  const status = rows.length
    ? `Showing ${offset + 1}–${end} of ${matched} matches`
    : matched
      ? "No rows at this offset"
      : "No matches";
  return [
    rows.length ? lines.join("\n") + "\n" : "",
    `${status} · ${total} mappings from ${sources} tokens`,
    end < matched ? `Next page: append --offset ${end} or use --all` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
