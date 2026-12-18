export type Groups = Map<string, Map<string, string>>;
const block = (members: Map<string, string>) =>
  "{\n" +
  Array.from(members, ([member, value]) => "  " + member + ": " + value).join(
    ",\n",
  ) +
  "\n}";
export function serialize(
  groups: Groups,
  variants: Groups,
  count: number,
  editor: Groups = new Map(),
) {
  const modes = [
    { id: "dark", suffix: "Dark", table: variants },
    { id: "editorGraph", suffix: "EditorGraph", table: editor },
  ].filter((m) => m.table.size);
  const imports = modes.map(({ id }) => 'import "./' + id + '.elyx" as ' + id);
  const base = Array.from(groups, ([group, members]) => {
    const links = modes
      .filter((m) => m.table.has(group))
      .map((m) => m.id + "." + group + m.suffix);
    return (
      (links.length ? "@variants(" + links.join(", ") + ")\n" : "") +
      "export " +
      group +
      " = tokens " +
      block(members)
    );
  });
  function context(id: string) {
    const mode = modes.find((m) => m.id === id);
    if (!mode) return "";
    const declarations = Array.from(
      mode.table,
      ([group, members]) =>
        "export " +
        group +
        mode.suffix +
        " = tokens : base." +
        group +
        " " +
        block(members),
    );
    return (
      [
        'import "./tokens.elyx" as base',
        "@context(" +
          (id === "dark" ? "appearance" : "theme") +
          "=" +
          id +
          ")\nfile {}",
        ...declarations,
      ].join("\n\n") + "\n"
    );
  }
  return {
    base: [...imports, ...base].join("\n\n") + "\n",
    dark: context("dark"),
    editorGraph: context("editorGraph"),
    count,
  };
}
