const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i" + name);
  svg.append(use);
  return svg;
}
document
  .querySelectorAll("[data-icon]")
  .forEach((node) => node.replaceWith(icon(node.dataset.icon)));
const readable = (s) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
const modeIcon = (id) =>
  ({ base: "Sun", "appearance=dark": "Moon", "theme=editorGraph": "Orbit" })[
    id
  ];
function typeIcon(type) {
  const badge = el(
    "span",
    undefined,
    "typeIcon " +
      (type === "color" ? "color" : type === "dimension" ? "dimension" : ""),
  );
  badge.title = readable(type);
  badge.append(
    icon(
      {
        color: "Palette",
        dimension: "Ruler",
        number: "Hash",
        duration: "Timer",
        shadow: "Blend",
        string: "Braces",
      }[type] || "Type",
    ),
  );
  return badge;
}
function copyButton(text) {
  const button = el("button", undefined, "plain copy");
  button.title = "Copy " + text;
  button.setAttribute("aria-label", button.title);
  button.append(icon("Copy"));
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      button.replaceChildren(icon("Check"));
      setTimeout(() => button.replaceChildren(icon("Copy")), 1400);
    } catch {
      notice("Select the text to copy it manually.");
    }
  };
  return button;
}
let returnFocus;
function panel(id) {
  const active = document.querySelector(".open");
  active?.classList.remove("open");
  $("shade").hidden = !id;
  if (id) {
    returnFocus = document.activeElement;
    $(id).classList.add("open");
    $(id).querySelector(".dismiss").focus();
  } else if (active) returnFocus?.focus();
}
$("browse").onclick = () => panel("library");
document
  .querySelectorAll(".dismiss,#shade")
  .forEach((b) => (b.onclick = () => panel()));
window.addEventListener("resize", () => panel());
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (e.key === "Escape") panel();
  if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
    e.preventDefault();
    panel();
    $("search").focus();
  }
});

let targetNames = new Map();
let data,
  baseline,
  groups = [],
  filtered = [],
  modes = [],
  page = 0,
  selected,
  context = "base",
  scope = "",
  scheme = "project",
  custom,
  busy = false;
const size = 50;
const label = (id) =>
  ({
    base: data?.studio ? "Light" : "Base",
    "appearance=dark": "Dark",
    "theme=editorGraph": "Graph",
  })[id] || id;
const num = (n) => n.toLocaleString();
function notice(text) {
  $("notice").textContent = text;
  $("notice").onclick = () => notice("");
}
async function request(action, body) {
  const res = await fetch(action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Request failed");
  return result;
}
function lock(value) {
  busy = value;
  document.body.classList.toggle("busy", value);
  for (const id of [
    "apply",
    "refresh",
    "preset",
    "settings",
    "export",
    "write",
  ])
    $(id).disabled = value || (!data && id === "export");
}
function resolve(value, chain = []) {
  const alias = typeof value === "string" && /^\{([^{}]+)\}$/.exec(value)?.[1];
  if (alias) {
    if (chain.includes(alias)) throw Error("Alias cycle at " + alias);
    chain.push(alias);
    return resolve(data.tokens[alias]?.value, chain);
  }
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolve(v, [...chain])]),
    );
  return value;
}
function displayField(row) {
  const group = row.elyx.split(".")[0];
  const member = row.elyx.split(".")[1];
  if (row.type === "shadow") {
    const field = ["X", "Y", "Blur", "Spread", "Color"].find(
      (s) => group.endsWith(s) || member.endsWith("-" + s.toLowerCase()),
    );
    const match = String(row.value).match(
      /^(\S+) (\S+) (\S+)(?: ([-.\d]+(?:px)?))? (.+)$/,
    );
    if (field && match)
      return match[{ X: 1, Y: 2, Blur: 3, Spread: 4, Color: 5 }[field]] ?? "0";
  }
  if (row.type === "typography" && row.value) {
    const field = Object.keys(row.value).find(
      (k) =>
        group.toLowerCase().endsWith(k.toLowerCase()) ||
        member.endsWith("-" + k),
    );
    if (field) return format(row.value[field]);
  }
  return format(row.value);
}
let initialGroups;
function compareNames() {
  const current = new Map(groups.map((group) => [group.elyx, group]));
  initialGroups ??= current;
  const removed = [...initialGroups.keys()].filter((key) => !current.has(key));
  const added = groups.filter((g) => !initialGroups.has(g.elyx));
  const modified = groups.filter((g) => initialGroups.has(g.elyx) && g.changed);
  const summary =
    num(added.length) +
    " added · " +
    num(removed.length) +
    " removed · " +
    num(modified.length) +
    " modified";
  $("diff").textContent = summary;
  $("diff").hidden = !(added.length || removed.length || modified.length);
  $("comparison").textContent = [
    summary,
    "",
    "Removed names",
    ...removed,
    "",
    "Added names",
    ...added.map((g) => g.elyx),
    "",
    "Modified names",
    ...modified.map((g) => g.elyx),
  ].join("\n");
}
$("diff").onclick = () => $("changes").showModal();
function groupRows() {
  const byName = new Map();
  const keys = Object.keys(data.tokens);
  const root = keys[0].split(".")[0];
  const skip = keys.every(
    (key) => key.startsWith(root + ".") && key.split(".").length > 2,
  )
    ? 1
    : 0;
  const contexts = new Set();
  const previous = baseline;
  for (const row of data.rows) {
    const { elyx, source, context, type } = row;
    const parts = source.split(".").slice(skip);
    const path =
      data.tokens[source].studio?.set?.split("/") ??
      parts.slice(0, Math.min(2, parts.length - 1));
    if (!byName.has(elyx))
      byName.set(elyx, {
        elyx,
        type,
        path,
        entries: new Map(),
        changed: false,
      });
    const group = byName.get(elyx);
    const chain = [];
    const value = resolve(data.tokens[source].value, chain);
    const id = source + "|" + context;
    if (
      !previous.has(id + "|" + elyx) ||
      previous.get(id + "|" + elyx) !== JSON.stringify(value)
    )
      group.changed = true;
    group.entries.set(context, { ...row, value, chain });
    contexts.add(context);
  }
  const priority = (g) =>
    g.path[0] === "semantic" && g.type === "color"
      ? /\.brand\./.test(g.entries.values().next().value.source)
        ? 0
        : 1
      : 2;
  groups = [...byName.values()].sort((a, b) => priority(a) - priority(b));
  targetNames = new Map();
  for (const row of data.rows) {
    if (!targetNames.has(row.source)) targetNames.set(row.source, []);
    targetNames.get(row.source).push(row.elyx);
  }
  for (const group of groups)
    if (
      initialGroups?.has(group.elyx) &&
      initialGroups.get(group.elyx).entries.size !== group.entries.size
    )
      group.changed = true;
  compareNames();
  modes = ["base", "appearance=dark", "theme=editorGraph"].filter((c) =>
    contexts.has(c),
  );
  $("columns").replaceChildren(
    mapping("Source path", "Elyx name"),
    ...modes.map((id) => {
      const heading = el("span", label(id));
      heading.prepend(icon(modeIcon(id)));
      return heading;
    }),
  );
  document.querySelector(".scroll").style.setProperty("--modes", modes.length);
  $("delta").textContent = num(groups.filter((g) => g.changed).length);
}
async function refresh(next = scheme, rules = custom) {
  if (busy) return;
  lock(true);
  notice("");
  try {
    const result = await request("review", { scheme: next, naming: rules });
    const first = !baseline;
    const old = data;
    data = result;
    try {
      if (first) {
        baseline = new Map(
          data.rows.map((r) => [
            r.source + "|" + r.context + "|" + r.elyx,
            JSON.stringify(resolve(data.tokens[r.source].value)),
          ]),
        );
        $("search").value = data.filter;
      }
      groupRows();
      const snapshot = data.studio;
      $("snapshot").hidden = !snapshot;
      if (snapshot) {
        const date = new Date(snapshot.updated).toLocaleString(undefined, {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        });
        $("snapshotSummary").textContent = [
          "Local snapshot",
          num(snapshot.paths) + " paths",
          date,
        ].join("  ·  ");
        $("origin").textContent =
          data.config.source +
          " — " +
          snapshot.file +
          " · Light & Dark" +
          (snapshot.sets ? " · " + snapshot.sets + " groups" : "") +
          " · " +
          num(data.rows.length) +
          " mappings including expanded fields.";
      }
    } catch (e) {
      data = old;
      throw e;
    }
    scheme = next;
    custom = rules;
    $("preset").value = scheme;
    $("project").textContent = data.project;
    const type = first ? data.type : $("type").value;
    $("type").replaceChildren(
      new Option("All types", ""),
      ...[...new Set(groups.map((g) => g.type))]
        .sort()
        .map((t) => new Option(t, t)),
    );
    $("type").value = type;
    $("rules").close();
    drawTree();
    filter();
  } catch (e) {
    $("preset").value = scheme;
    if ($("rules").open) $("issue").textContent = e.message;
    else notice(e.message);
  } finally {
    lock(false);
  }
}
$("findGroup").oninput = drawTree;
function drawTree() {
  const query = $("findGroup").value.trim().toLowerCase();
  const tree = $("tree");
  tree.replaceChildren();
  function item(parent, title, key, count) {
    const b = el("button", undefined, scope === key ? "active" : "");
    if (!key) b.append(icon("LayoutGrid"));
    const titleNode = el("span", readable(title));
    titleNode.title = title;
    b.append(titleNode);
    b.append(el("span", num(count)));
    b.onclick = () => {
      panel();
      scope = key;
      drawTree();
      filter();
    };
    parent.append(b);
  }
  item(tree, "All tokens", "", groups.length);
  const branches = new Map();
  for (const {
    path: [tier, part],
  } of groups) {
    if (!tier || ![tier, part].some((x) => x?.toLowerCase().includes(query)))
      continue;
    if (!branches.has(tier)) branches.set(tier, new Map());
    const children = branches.get(tier);
    children.set(part, (children.get(part) || 0) + 1);
  }
  for (const [tier, children] of branches) {
    const folder = el("details");
    folder.open =
      !!query ||
      scope.split(".")[0] === tier ||
      (!scope && tier === "component");
    const summary = el("summary", readable(tier));
    summary.prepend(
      icon(
        { component: "Component", semantic: "Layers", core: "Box" }[tier] ||
          "FolderClosed",
      ),
    );
    summary.append(icon("ChevronRight"));
    folder.append(summary);
    if (!query || children.has(undefined))
      item(
        folder,
        "All " + (tier === "component" ? "components" : tier + " tokens"),
        tier,
        [...children.values()].reduce((a, b) => a + b, 0),
      );
    for (const [key, count] of children)
      if (key) item(folder, key, tier + "." + key, count);
    tree.append(folder);
  }
}
function filter() {
  const query = $("search").value.trim().replaceAll("/", ".").toLowerCase();
  filtered = groups.filter(
    (g) =>
      (!scope ||
        g.path.slice(0, scope.split(".").length).join(".") === scope) &&
      (!$("type").value || g.type === $("type").value) &&
      (!$("changed").checked || g.changed) &&
      (!query ||
        g.elyx.toLowerCase().includes(query) ||
        [...g.entries.values()].some((e) =>
          e.source.toLowerCase().includes(query),
        )),
  );
  page = 0;
  $("title").textContent = scope
    ? readable(scope.split(".").at(-1))
    : "All tokens";
  $("count").textContent = num(filtered.length);
  $("count").title = data.studio
    ? num(data.studio.paths) + " Studio paths"
    : num(Object.keys(data.tokens).length) + " source tokens";
  draw();
}
function format(value) {
  if (value && typeof value === "object")
    return "unit" in value
      ? value.value + value.unit
      : JSON.stringify(value, null, 2);
  return String(value);
}
function paintColor(node, value) {
  const color = String(value);
  if (!CSS.supports("color", color)) return;
  node.style.backgroundImage =
    "linear-gradient(" +
    color +
    ", " +
    color +
    "), repeating-conic-gradient(#dedee6 0 25%,white 0 50%)";
  node.style.backgroundSize = "100% 100%, 10px 10px";
}
function swatch(value) {
  const node = el("i", undefined, "swatch");
  paintColor(node, value);
  node.title = value;
  return node;
}
let separator = location.hash === "#slashes" ? "/" : ".";
function showSeparator() {
  $("separator").textContent = "a" + separator + "b";
  $("separator").setAttribute("aria-pressed", String(separator === "/"));
}
showSeparator();
$("separator").onclick = () => {
  separator = separator === "." ? "/" : ".";
  showSeparator();
  history.replaceState(
    null,
    "",
    location.pathname + location.search + (separator === "/" ? "#slashes" : ""),
  );
  const scroll = $("rows").parentElement;
  const top = scroll.scrollTop;
  draw();
  scroll.scrollTop = top;
};
function original(key) {
  return (data.tokens[key]?.studio?.path ?? key).replaceAll(".", separator);
}
function mapping(path, target) {
  const pair = el("span", undefined, "identity");
  const name = el("b", target);
  const source = el("small");
  for (const [i, part] of path.split(separator).entries()) {
    if (i) source.append(separator, document.createElement("wbr"));
    source.append(part);
  }
  pair.append(source, el("i", "→", "direction"), name);
  return pair;
}
function colorLabel(text) {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(
    text,
  );
  if (!match) return /^#[a-f0-9]+$/i.test(text) ? text.toUpperCase() : text;
  const alpha = Number(match[4] ?? 1);
  const hex = match
    .slice(1, 4)
    .map((x) => Number(x).toString(16).padStart(2, "0"))
    .join("");
  return (
    "#" +
    hex.toUpperCase() +
    (alpha < 1 ? " " + Math.round(alpha * 100) + "%" : "")
  );
}
function draw() {
  const list = $("rows");
  list.replaceChildren();
  list.parentElement.scrollTop = 0;
  const start = page * size;
  const rows = filtered.slice(start, start + size);
  if (!rows.includes(selected)) selected = rows[0];
  for (const group of rows) {
    const button = el(
      "button",
      undefined,
      "row" + (group === selected ? " selected" : ""),
    );
    const entry =
      group.entries.get("base") || group.entries.values().next().value;
    const path = original(entry.source);
    button.title = path + " → " + group.elyx;
    button.append(mapping(path, group.elyx + (group.changed ? " •" : "")));
    for (const mode of modes) {
      const cell = el("span");
      const record = group.entries.get(mode);
      if (!record) cell.textContent = "—";
      else if (
        group.type === "color" ||
        (group.type === "shadow" &&
          (group.elyx.split(".")[0].endsWith("Color") ||
            group.elyx.endsWith("-color")))
      ) {
        const text = displayField(record);
        cell.className = "paint";
        cell.append(swatch(text), el("code", colorLabel(text)));
        cell.title = text;
      } else {
        cell.append(el("code", displayField(record)));
        cell.title = displayField(record);
      }
      button.append(cell);
    }
    button.onclick = () => {
      list.querySelector(".selected")?.classList.remove("selected");
      button.classList.add("selected");
      selected = group;
      inspect();
      if (innerWidth <= 1080) panel("inspector");
    };
    list.append(button);
  }
  if (!rows.length)
    list.append(
      el(
        "div",
        "No matching tokens. Try a different scope or filter.",
        "empty",
      ),
    );
  $("range").textContent = rows.length
    ? num(start + 1) +
      "–" +
      num(start + rows.length) +
      " of " +
      num(filtered.length)
    : "0 results";
  $("pages").textContent =
    page + 1 + " / " + Math.max(1, Math.ceil(filtered.length / size));
  $("prev").disabled = page === 0;
  $("next").disabled = start + size >= filtered.length;
  inspect();
}
function pathText(path) {
  const node = el("code");
  path.split(separator).forEach((part, i) => {
    if (i) node.append(separator, el("wbr"));
    node.append(part);
  });
  return node;
}
function inspect() {
  const box = $("details");
  box.replaceChildren();
  if (!selected) {
    box.append(el("p", "Select a token to inspect its value and references."));
    return;
  }
  const { type, elyx, entries } = selected;
  const entry =
    entries.get(context) ||
    entries.get("base") ||
    entries.values().next().value;
  const sample = el("div", undefined, "sample");
  const v = entry.value;
  if (type === "color") paintColor(sample, v);
  else if (type === "dimension") {
    const bar = el("i");
    bar.style.width =
      Math.min(
        240,
        parseFloat(format(v)) *
          (format(v).endsWith("rem") ? data.config.rem : 1),
      ) + "px";
    sample.append(bar);
  } else if (type === "typography" || type.startsWith("font")) {
    sample.textContent = "Aa";
    sample.style.fontSize =
      v.fontSize || (type === "fontSize" ? String(v) : "36px");
    sample.style.fontFamily =
      v.fontFamily || (type === "fontFamily" ? v : "inherit");
    sample.style.fontWeight =
      v.fontWeight || (type === "fontWeight" ? v : "400");
  } else if (type === "shadow") {
    const tile = el("div");
    tile.style.cssText =
      "background:white;width:70px;height:56px;border-radius:10px";
    tile.style.boxShadow = v;
    sample.append(tile);
  } else sample.append(el("code", format(v)));
  const heading = el("div", undefined, "tokenTitle");
  heading.append(el("h2", elyx), copyButton(elyx));
  const badge = el("div", undefined, "kind");
  badge.append(typeIcon(type), readable(type));
  box.append(heading, badge);
  const tabs = el("div", undefined, "tabs");
  for (const id of modes) {
    if (!entries.has(id)) continue;
    const b = el("button", label(id));
    b.prepend(icon(modeIcon(id)));
    b.setAttribute("aria-pressed", String(id === entry.context));
    b.onclick = () => {
      context = id;
      inspect();
      $("details").querySelector("[aria-pressed=true]")?.focus();
    };
    tabs.append(b);
  }
  if (tabs.childElementCount > 1) box.append(tabs);
  const rendered = displayField(entry);
  const value = el("div", undefined, "value");
  value.append(el("code", rendered), copyButton(rendered));
  const preview = el("div", undefined, "preview");
  preview.append(sample, value);
  const source = el("div", undefined, "source");
  const key = original(entry.source);
  source.append(pathText(key), copyButton(key));
  box.append(preview, el("h3", "Source path"), source);
  const meta = data.tokens[entry.source].studio;
  if (meta?.set) box.append(el("p", meta.set, "setPath"));
  if (meta?.description) box.append(el("p", meta.description, "description"));
  if (entry.chain.length) {
    box.append(el("h3", "Alias chain"));
    const chain = el("ol", undefined, "chain");
    for (const path of entry.chain) {
      const li = el("li");
      const names = targetNames.get(path);
      if (names) li.append(el("b", names[0]));
      li.append(pathText(original(path)));
      chain.append(li);
    }
    box.append(chain);
  }
  const old = originalNames.get(entry.source + "|" + entry.context);
  if (selected.changed && old)
    box.append(el("h3", "At session start"), el("code", old.join("\n")));
}
const originalNames = new Map();
$("prev").onclick = () => {
  page--;
  draw();
};
$("next").onclick = () => {
  page++;
  draw();
};
for (const id of ["search", "type", "changed"]) $(id).oninput = filter;
$("refresh").onclick = () => refresh();
let draft;
function namingDraft() {
  if ($("editor").hidden) return draft;
  const value = JSON.parse($("editor").value);
  if (
    !Array.isArray(value?.rules) ||
    value.rules.some((rule) => !rule || typeof rule !== "object")
  )
    throw Error("Expected a list of rules.");
  return value;
}
function renderRules() {
  const container = $("ruleList");
  container.replaceChildren();
  draft.rules.forEach((rule, index) => {
    const line = el("div", undefined, "rule");
    line.append(el("b", String(index + 1).padStart(2, "0")));
    for (const key of ["match", "type", "group", "member"]) {
      const input = el("input");
      input.placeholder = {
        match: "Path pattern",
        type: "Any",
        group: "Group",
        member: "Member",
      }[key];
      input.setAttribute("aria-label", "Rule " + (index + 1) + " " + key);
      input.value = rule[key] ?? "";
      input.spellcheck = false;
      input.oninput = () => {
        if (key === "type" && !input.value) delete rule.type;
        else rule[key] = input.value;
      };
      const label = el("label");
      label.append(
        el(
          "span",
          {
            match: "Source pattern",
            type: "Type",
            group: "Elyx group",
            member: "Member",
          }[key],
        ),
        input,
      );
      line.append(label);
    }
    for (const [name, glyph, delta] of [
      ["Move up", "ArrowDown", -1],
      ["Move down", "ArrowDown", 1],
      ["Remove", "X", 0],
    ]) {
      const action = el("button", undefined, "plain");
      action.title = name + " · Rule " + (index + 1);
      action.setAttribute("aria-label", action.title);
      const image = icon(glyph);
      if (delta === -1) image.style.transform = "rotate(180deg)";
      action.append(image);
      action.disabled = delta
        ? index + delta < 0 || index + delta >= draft.rules.length
        : draft.rules.length === 1;
      action.onclick = () => {
        draft.rules.splice(index, 1);
        if (delta) draft.rules.splice(index + delta, 0, rule);
        renderRules();
        container.children[index + delta]?.querySelector("input")?.focus();
      };
      line.append(action);
    }
    container.append(line);
  });
  $("casing").value = draft.casing || "camel";
}
$("casing").onchange = (e) => (draft.casing = e.target.value);
$("addRule").onclick = () => {
  draft.rules.unshift({ match: "", group: "", member: "" });
  renderRules();
  $("ruleList").querySelector("input").focus();
};
function editorView(raw) {
  $("editor").hidden = !raw;
  $("visual").hidden = raw;
  $("formView").setAttribute("aria-pressed", String(!raw));
  $("jsonView").setAttribute("aria-pressed", String(raw));
  $("issue").textContent = "";
  if (raw) $("editor").value = JSON.stringify(draft, null, 2);
  else renderRules();
}
$("jsonView").onclick = () => {
  if ($("editor").hidden) editorView(true);
};
$("formView").onclick = () => {
  try {
    draft = namingDraft();
    editorView(false);
  } catch (e) {
    $("issue").textContent = e.message;
  }
};
function edit() {
  draft = structuredClone(
    data?.config.naming || {
      rules: [{ match: "**", group: "{type}Tokens", member: "{1}" }],
    },
  );
  editorView(false);
  $("rules").showModal();
  $("ruleList").scrollTop = 0;
}
$("settings").onclick = edit;
$("preset").onchange = (e) => {
  const id = e.target.value;
  e.target.value = scheme;
  if (id === "custom") edit();
  else refresh(id);
};
$("apply").onclick = () => {
  try {
    refresh("custom", namingDraft());
  } catch (e) {
    $("issue").textContent = e.message;
  }
};
$("download").onclick = async () => {
  try {
    const naming = namingDraft();
    await request("review", { scheme: "custom", naming });
    const link = el("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ ...data.config, naming }, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    link.download = "elyx-token-sync.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (e) {
    $("issue").textContent = e.message;
  }
};
$("export").onclick = () => {
  $("summary").textContent =
    $("diff").textContent +
    " since opening. " +
    "Write all " +
    num(groups.length) +
    " names to " +
    data.output +
    " using " +
    $("preset").selectedOptions[0].text +
    "? Filters only affect the preview.";
  $("confirm").showModal();
};
$("cancel").onclick = () => $("confirm").close();
$("write").onclick = async () => {
  lock(true);
  $("write").textContent = "Validating…";
  try {
    const result = await request("export", {
      scheme,
      naming: custom,
      revision: data.revision,
    });
    notice(
      (data.studio
        ? num(data.studio.paths) + " Studio paths"
        : num(result.count) + " source tokens") +
        " exported to " +
        data.output,
    );
  } catch (e) {
    notice(e.message);
  } finally {
    $("confirm").close();
    lock(false);
    $("write").textContent = "Validate and export";
  }
};
refresh().then(() => {
  for (const row of data?.rows || []) {
    const key = row.source + "|" + row.context;
    if (!originalNames.has(key)) originalNames.set(key, []);
    originalNames.get(key).push(row.elyx);
  }
});
