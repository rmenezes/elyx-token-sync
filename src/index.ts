export type { Naming, NamingRule } from "./naming.js";
import { load } from "./source.js";
import { compile } from "./compiler.js";
import { withLibrary, publish, compare } from "./library.js";
import type { Options } from "./model.js";
export type { Options, Token } from "./model.js";
export { compile };
export function generate(source: string, rem = 16, naming?: Options["naming"]) {
  return compile(load(source), rem, naming);
}
export function build(options: Options) {
  const library = generate(options.source, options.rem, options.naming);
  withLibrary(library, options.output, publish);
  return library.count;
}
export function check(options: Options) {
  const library = generate(options.source, options.rem, options.naming);
  const changes = withLibrary(library, options.output, compare);
  return { count: library.count, changes };
}
export { preview, type PreviewOptions } from "./preview.js";
export type { Mapping } from "./model.js";
