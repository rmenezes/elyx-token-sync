# Elyx Token Sync

Turn a [Tokens Studio](https://tokens.studio/) export into a local [Elyx](https://elyx.design/docs/design-system) design system. Compare names and values before you export, then open the generated library in the Elyx token editor.

For example, the source token `button.primary.bg` becomes `button.primary-bg` in Elyx. Light and dark values appear on the same row.

The CLI reads local files. It doesn't sign in to Tokens Studio, fetch cloud updates, or publish your library.

## Install the CLI

You need Git, Node.js 20 or later, and npm. To build or check a library, install the Elyx CLI and verify that `elyx --version` works. You can preview names without Elyx.

Clone this repository and build the CLI. The following commands use a macOS or Linux shell.

```sh
git clone https://github.com/rmenezes/elyx-token-sync.git
cd elyx-token-sync
npm ci
npm run build
npm link
elyx-token-sync --version
```

If you prefer to skip `npm link`, replace `elyx-token-sync` in the examples with `node /path/to/elyx-token-sync/dist/cli.js`.

## Create your first library

1. In Tokens Studio, open your project and select the branch you want to export.
2. Go to **Exports > DTCG JSON** and select **Download all**. Keep the ZIP file intact. The importer expects `mode/light.json` and `mode/dark.json` with matching token paths.
3. Create a separate folder for your design system. Replace the download path if your browser saved the ZIP elsewhere.

   ```sh
   mkdir -p my-library/snapshot
   cd my-library
   cp "$HOME/Downloads/dtcg-tokens.zip" snapshot/
   elyx-token-sync init --source ./snapshot --output ./design-system --preset source
   ```

   The CLI creates `elyx-token-sync.json` in the current directory. To browse by Studio set, also download the **JSON** export from the same branch and save it as `snapshot/tokens.zip`.

4. Open the preview.

   ```sh
   elyx-token-sync preview --open
   ```

   Search for a source path or an Elyx name. Select a row to inspect its values and aliases. The **a.b** button switches the source path between dots and slashes. It doesn't change the exported name.

5. Select **Export to Elyx** and confirm the destination. Export includes the entire library, even when you filter the preview. Press **Ctrl+C** in the terminal to stop the preview server.

6. Open the generated project.

   ```sh
   elyx ./design-system
   ```

   If Elyx shows an empty **Recent Files** list, choose **File > Open File** and open `tokens/tokens.elyx`. Look for the **Base** and **appearance=dark** columns.

Keep your snapshots, generated files, and local preview URL private if your tokens are confidential. The preview server listens on the local computer.

## Update a library

Replace the ZIP files in `snapshot` with fresh exports from the same branch. Select **Refresh** in an open preview, or run these commands from the folder that contains your configuration.

```sh
elyx-token-sync preview --filter button
elyx-token-sync build
elyx-token-sync check
```

The CLI validates the new library in a temporary folder before it updates generated files. Keep the output folder outside the source folder. Edit the source or naming rules instead of editing generated files.

To change the input location, edit `source` in `elyx-token-sync.json`. You can point it directly at a ZIP, a JSON file, or a folder of non-overlapping token sets. Configuration paths are relative to the configuration file. A command-line path overrides the saved path for one run and resolves from your current directory.

```sh
elyx-token-sync preview --source "$HOME/Downloads/dtcg-tokens.zip" --open
```

## Choose token names

The `source` preset keeps the spelling and order of the source segments. It's the default for Studio mode archives. Elyx 1.0.1 accepts a group and a member separated by one dot. The exporter joins additional segments with hyphens.

| Source path | Elyx name | Reason |
| --- | --- | --- |
| `button.primary.bg` | `button.primary-bg` | Keep the abbreviation and segment order. |
| `brand.400` | `brand.n400` | Start a numeric member with a letter. |
| `text.muted` | `text_.muted` | Avoid the reserved symbols `text` and `icon`. |
| `accent` | `root.accent` | Give a single name a group. |

Try `--preset component`, `semantic`, `category`, or `hierarchy` to compare other naming schemes. Use **Naming rules** to edit the rules, then download the configuration and save it beside your original configuration. Restart the CLI to load the saved changes. The preview compares changes with the start of the current session.

For example, this configuration maps `component.button.primary.bg` to `button.primary-bg`.

```json
{
  "source": "./snapshot",
  "output": "./design-system",
  "naming": {
    "casing": "source",
    "rules": [
      { "match": "component.*.**", "group": "{1}", "member": "{2}" },
      { "match": "*.**", "group": "{1}", "member": "{2}" },
      { "match": "**", "group": "root", "member": "{1}" }
    ]
  }
}
```

The first matching rule wins. A `*` captures one segment. A final `**` captures one or more segments. Use `{1}` and `{2}` to insert captures in order. If two paths produce the same name, add a more specific rule before the fallback.

## Use the library in another Elyx project

If your project and `design-system` are sibling folders, add the following dependency to your project's `elyx.json`. Keep any existing dependencies.

```json
{
  "dependencies": {
    "theme": "path:../design-system"
  }
}
```

Run `elyx deps fetch` from the consuming project. Import the library and reference a name from the preview. This example assumes your source includes a color named `button.primary.bg`.

```elyx
import "@theme/tokens.elyx" as theme

sample = frame {
  width: 160px,
  height: 48px,
  fill: theme.button.primary-bg
}
```

Run `elyx diagnostics` to check the bindings. Version the library separately from the CLI. Record the source revision and CLI version with each release. Treat removed names and type changes as breaking changes.

## Command reference

| Command | What it does |
| --- | --- |
| `init` | Save paths and naming rules. An existing configuration stays intact. |
| `preview` | Compare names in the terminal. Add `--open` for the browser or `--json` for scripts. |
| `build` | Validate the library and update changed files. |
| `check` | Compare without writing. Exit codes are 0 for current, 1 for differences, and 2 for execution errors. |
| `watch` | Build once and rebuild when local JSON files change. Run `build` manually after replacing a ZIP. |

Run `elyx-token-sync <command> --help` for options. Use `--config` to select a different configuration.

## Import limits

- The Studio ZIP importer reads the light and dark mode files only. For other layouts, select compatible JSON sets yourself. The CLI doesn't merge conflicting sets.
- A Studio font stack uses its first family. Typography and layered shadows expand into individual fields, so the number of generated entries can exceed the number of source paths.
- The preview uses browser fonts and source values. Verify the result in Elyx before you release a library.

## Develop and test

From the repository root, run `npm ci`, `npm test`, and `npm run format:check`. The integration tests require the Elyx CLI. Use synthetic test data and keep private exports outside the repository.

## License

[MIT](LICENSE). The bundled [Inter font](web/Inter-LICENSE.txt) and [Lucide icons](web/Lucide-LICENSE.txt) have their own licenses.
