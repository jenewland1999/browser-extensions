import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import {
  ACCENTS,
  BACKGROUND_PATTERNS,
  applySkinTone,
  checkImportDepth,
  createLink,
  createSection,
  nodeDepth,
  subtreeDepth,
  type SectionNode,
  inferNameFromUrl,
  MAX_BACKGROUND_DATA_URL_LENGTH,
  MAX_ICON_DATA_URL_LENGTH,
  MAX_DEPTH,
  normalizeImageDataUrl,
  parseImport,
  THEMES,
} from "#built/model.js";

function firstLink(imported: ReturnType<typeof parseImport>) {
  const node = imported.sections[0]?.children[0];
  assert.ok(node?.type === "link");
  return node;
}
const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));

test("build emits loadable new tab extension", async () => {
  const files = await readdir("dist", { recursive: true });
  assert.ok(files.includes("newtab.html"));
  assert.ok(files.includes("newtab.js"));
  assert.ok(files.includes("emoji-data.json"));
  assert.ok(files.includes("icons/icon-16.png"));
  assert.ok(files.includes("icons/icon-128.png"));
  assert.ok(files.includes("fonts/geist-latin-wght-normal.woff2"));
  assert.ok(files.includes("licenses/LICENSE-Geist-OFL.txt"));
  assert.ok(files.includes("licenses/LICENSE-unicode-emoji-json-MIT.txt"));
  assert.ok(files.every((path) => !path.endsWith(".ts")));
});

test("packages required third-party notices in the extension", async () => {
  const [geist, emoji] = await Promise.all([
    readFile("dist/licenses/LICENSE-Geist-OFL.txt", "utf8"),
    readFile("dist/licenses/LICENSE-unicode-emoji-json-MIT.txt", "utf8"),
  ]);
  assert.match(geist, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(emoji, /Copyright \(c\) 2019 Mu-An Chiou/);
});

test("registers packaged extension icons", () => {
  assert.deepEqual(manifest.icons, {
    16: "icons/icon-16.png",
    32: "icons/icon-32.png",
    48: "icons/icon-48.png",
    128: "icons/icon-128.png",
  });
});

test("bundles full categorized Unicode emoji data", async () => {
  const groups: { emojis: [string, string, number][] }[] = JSON.parse(
    await readFile("dist/emoji-data.json", "utf8"),
  );
  assert.equal(groups.length, 9);
  assert.ok(groups.reduce((count, group) => count + group.emojis.length, 0) >= 1900);
  assert.ok(groups.some((group) => group.emojis.some(([emoji]) => emoji === "🫶")));
});

test("new tab exposes locked toolbar and overflow controls", async () => {
  const html = await readFile("dist/newtab.html", "utf8");
  assert.match(html, /<title>New Tab - Tessera<\/title>/);
  assert.match(html, /id="hide-toolbar" type="button" role="menuitem" data-icon="eye-off"/);
  assert.match(html, /id="expand-all-menu"/);
  assert.match(html, /id="collapse-all-menu"/);
  assert.match(html, /id="more-menu-button"/);
  assert.match(html, /id="help-dialog"/);
  assert.match(html, /id="reset-extension"/);
});

test("new tab exposes theme and background choices", async () => {
  const [html, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  for (const theme of THEMES) {
    assert.match(html, new RegExp(`value="${theme}"`));
  }
  for (const pattern of BACKGROUND_PATTERNS) {
    assert.match(html, new RegExp(`value="${pattern}"`));
    assert.match(css, new RegExp(`data-background-pattern="${pattern}"`));
  }
  assert.doesNotMatch(html, /value="offset-bricks"/);
  assert.doesNotMatch(html, /value="ripples"/);
  for (const removed of ["triangles", "triangle-lattice", "tetris", "maze", "temple", "jigsaw"]) {
    assert.doesNotMatch(html, new RegExp(`value="${removed}"`));
  }
  assert.match(html, /name="background-type"[^>]+value="blank"/);
  assert.match(html, /name="background-type"[^>]+value="pattern"/);
  assert.match(html, /name="background-type"[^>]+value="image"/);
  assert.doesNotMatch(css, /\.segmented \{[^}]+padding:/);
  assert.match(html, /id="background-drop-zone"/);
  assert.match(html, /id="pattern-picker-list" role="listbox"/);
});

test("new tab persists onboarding and provides a returning empty state", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /structuredStartOnboardingComplete/);
  assert.match(script, /Nothing here yet/);
  assert.match(script, /data-empty="link"/);
  assert.match(script, /Add first link/);
  assert.match(script, /class="welcome-paths" \$\{welcomeChoicesOpen \? "hidden" : ""\}/);
  assert.match(script, /welcomeChoicesOpen = false/);
  assert.match(script, /toolbarActivationBlockedUntil/);
  assert.doesNotMatch(script, /data-empty="section"/);
  assert.match(script, /data-empty="import"/);
});

test("uses only local storage and favicon permissions", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["favicon", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.chrome_url_overrides.newtab, "newtab.html");
});

test("imports Structured Start Tab nested panels", () => {
  const imported = parseImport([
    {
      type: "sst-panel",
      ident: "outer",
      header: "Work",
      direction: "vertical",
      grow: "4",
      content: [
        { type: "link", ident: "docs", name: "Docs", url: "https://example.com/docs" },
        {
          type: "sst-panel",
          ident: "inner",
          header: "Repos",
          direction: "horizontal",
          content: [
            { type: "link", ident: "repo", name: "Repo", url: "https://github.com/example/repo" },
          ],
        },
      ],
    },
    { type: "section", id: "trash", header: "Trash", content: [] },
  ]);

  assert.equal(imported.sections.length, 1);
  assert.equal(imported.sections[0]?.name, "Work");
  assert.equal(imported.sections[0]?.direction, "vertical");
  assert.equal(imported.sections[0]?.grow, 4);
  assert.equal(imported.sections[0]?.children[1]?.type, "section");
  assert.equal(imported.sections[0]?.children[1]?.name, "Repos");
  assert.equal(firstLink(imported).openMode, "current");
  assert.equal(imported.itemGap, 0);
  assert.equal(imported.pagePadding, 18);
});

test("normalizes new appearance and link settings", () => {
  const imported = parseImport({
    version: 1,
    locked: false,
    theme: "light",
    density: "compact",
    itemGap: 12,
    sectionGap: 16,
    pagePadding: 30,
    backgroundPattern: "cubes",
    backgroundType: "pattern",
    backgroundColor: "#eff6ff",
    backgroundImage:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==",
    inspectorMode: "docked",
    inspectorSide: "left",
    showItemCounts: false,
    sections: [
      {
        id: "section",
        type: "section",
        name: "Links",
        direction: "horizontal",
        children: [
          {
            id: "link",
            type: "link",
            name: "Example",
            url: "https://example.com",
            openMode: "window",
            color: "fuchsia",
            faviconBackground: true,
            faviconPadding: 6,
            faviconRadius: 50,
          },
        ],
      },
    ],
  });
  assert.equal(imported.itemGap, 12);
  assert.equal(imported.sectionGap, 16);
  assert.equal(imported.pagePadding, 30);
  assert.equal(imported.backgroundPattern, "cubes");
  assert.equal(imported.backgroundType, "pattern");
  assert.equal(imported.backgroundColor, "#eff6ff");
  assert.match(imported.backgroundImage, /^data:image/);
  assert.equal(imported.inspectorMode, "docked");
  assert.equal(imported.inspectorSide, "left");
  assert.equal(imported.showItemCounts, false);
  assert.equal(firstLink(imported).openMode, "window");
  assert.equal(imported.sections[0]?.children[0]?.color, "fuchsia");
  assert.equal(firstLink(imported).faviconBackgroundLight, true);
  assert.equal(firstLink(imported).faviconBackgroundDark, true);
  assert.equal(firstLink(imported).faviconPadding, 6);
  assert.equal(firstLink(imported).faviconRadius, 50);
});

test("bounds space shares", () => {
  const imported = parseImport({
    version: 1,
    sections: [
      {
        id: "section",
        type: "section",
        name: "Section",
        direction: "vertical",
        grow: 20,
        children: [],
      },
    ],
  });
  assert.equal(imported.sections[0]?.grow, 6);
});

test("normalizes every supported theme, background, and accent", () => {
  for (const theme of THEMES) {
    assert.equal(parseImport({ version: 1, theme, sections: [] }).theme, theme);
  }
  for (const backgroundPattern of BACKGROUND_PATTERNS) {
    assert.equal(
      parseImport({ version: 1, backgroundPattern, sections: [] }).backgroundPattern,
      backgroundPattern,
    );
  }
  for (const color of ACCENTS) {
    const imported = parseImport({
      version: 1,
      sections: [{ id: "section", type: "section", name: "Section", color, children: [] }],
    });
    assert.equal(imported.sections[0]?.color, color);
  }

  const fallback = parseImport({
    version: 1,
    theme: "unknown",
    backgroundPattern: "unknown",
    sections: [{ id: "section", type: "section", name: "Section", color: "unknown" }],
  });
  assert.equal(fallback.theme, "system");
  assert.equal(fallback.backgroundPattern, "grid");
  assert.equal(fallback.sections[0]?.color, "slate");
});

test("migrates offset brickwork to brickwork", () => {
  const imported = parseImport({ version: 1, backgroundPattern: "offset-bricks", sections: [] });
  assert.equal(imported.backgroundPattern, "bricks");
});

test("removed patterns migrate to blank backgrounds", () => {
  for (const backgroundPattern of [
    "triangles",
    "triangle-lattice",
    "tetris",
    "maze",
    "temple",
    "jigsaw",
  ]) {
    const imported = parseImport({ version: 1, backgroundPattern, sections: [] });
    assert.equal(imported.backgroundType, "blank");
  }
});

test("new tab sections link actions", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /class="settings-group link-actions"/);
  assert.match(script, /class="settings-group inspector-actions"/);
  assert.match(script, /<h2>Actions<\/h2>/);
  assert.match(script, /<h2>Appearance<\/h2>/);
  assert.match(script, /<span>Flow<\/span><select name="direction">/);
  assert.match(script, /!node\.unmodifiedDuplicate/);
  assert.match(script, /unmodifiedDuplicate: true/);
});

test("preserves duplicate modification state", () => {
  const imported = parseImport({
    version: 1,
    sections: [
      {
        id: "section",
        type: "section",
        name: "Section",
        children: [
          {
            id: "copy",
            type: "link",
            name: "Link copy",
            url: "https://example.com",
            unmodifiedDuplicate: true,
          },
        ],
      },
    ],
  });
  assert.equal(firstLink(imported).unmodifiedDuplicate, true);
});

test("accent controls show swatches and preview choices", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /control\.classList\.add\("accent-select"\)/);
  assert.match(script, /list\.classList\.add\("accent-list"\)/);
  assert.match(script, /previewAccent\(source\.value\)/);
  assert.match(css, /\.accent-select \.select-button::before/);
  assert.match(css, /\.accent-list button::before/);
});

test("uses a reviewed import dialog and independent export switches", async () => {
  const [html, script, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(
    html,
    /id="export-items"\s+autocomplete="off"\s+type="checkbox"\s+role="switch"\s+checked/,
  );
  assert.match(
    html,
    /id="export-settings"\s+autocomplete="off"\s+type="checkbox"\s+role="switch"\s+checked/,
  );
  assert.match(html, /id="import-data"/);
  assert.match(html, /id="import-dialog"/);
  const importDropZone = html.match(/<div\s+[^>]*id="import-drop-zone"[^>]*>/)?.[0] ?? "";
  assert.match(importDropZone, /class="file-drop-zone import-drop-zone"/);
  assert.match(importDropZone, /role="button"/);
  assert.match(importDropZone, /tabindex="0"/);
  assert.doesNotMatch(html, /id="choose-import-file"/);
  assert.match(html, /class="file-drop-zone background-drop-zone"/);
  assert.match(script, /dropZone\.classList\.add\("file-drop-zone"\)/);
  assert.match(html, /id="import-items" type="checkbox" role="switch"/);
  assert.match(html, /id="import-settings" type="checkbox" role="switch"/);
  assert.match(html, /id="confirm-import" type="button" disabled/);
  assert.match(html, /id="import-items-preview"/);
  assert.match(html, /id="import-settings-preview"/);
  assert.match(html, /id="report-import-bug"/);
  assert.match(html, /id="export-data"/);
  assert.match(
    html,
    /<section class="settings-group danger-zone">[\s\S]+<h2>Danger Zone<\/h2>[\s\S]+id="clear-grid"/,
  );
  assert.doesNotMatch(html, /<div class="transfer-block">\s*<h3>Import<\/h3>/);
  assert.match(
    css,
    /\.import-dialog\[open\] \{[\s\S]+display: flex;[\s\S]+flex-direction: column;/,
  );
  assert.match(css, /\.import-dialog-content \{[\s\S]+overflow-y: auto;/);
  assert.match(css, /\.import-preview-list \{[\s\S]+height: clamp\(/);
  assert.match(css, /\.import-preview-list \{[\s\S]+grid-auto-rows: max-content;/);
  assert.match(css, /\.import-preview-list \{[\s\S]+overflow-y: scroll;/);
  assert.match(css, /\.import-error \.secondary-button \{[\s\S]+text-decoration: none;/);
  assert.match(css, /\.import-selection \{[\s\S]+padding: 0;/);
  assert.match(css, /\.import-selection \.field \{[\s\S]+background: transparent;/);
  assert.match(css, /\.import-tree-item\.link \{[\s\S]+grid-template-columns: 14px/);
  assert.match(css, /\.import-tree-item\.link \{[\s\S]+border: 1px solid/);
  const importSelectionFieldStyle =
    css.match(/\.import-selection \.field \{([\s\S]+?)\n\}/)?.[1] ?? "";
  assert.doesNotMatch(importSelectionFieldStyle, /border-bottom/);
  const dialogActionsStyle = css.match(/\.dialog-actions \{([\s\S]+?)\n\}/)?.[1] ?? "";
  assert.doesNotMatch(dialogActionsStyle, /border-top/);
  assert.match(script, /type: "tessera-export"/);
  assert.match(script, /payload\.sections = sections/);
  assert.match(script, /payload\.settings = settings/);
  assert.match(script, /openImportDialog/);
  assert.match(script, /readImportCandidate/);
  assert.match(script, /Structured Start Tab/);
  assert.match(script, /clipboardData/);
  assert.match(script, /drag-over/);
  assert.match(script, /icon\("external-link", 14\)/);
  assert.match(script, /import-tree-heading/);
  assert.match(script, /import-tree-section/);
  assert.match(script, /import-tree-url/);
  assert.match(script, /importCandidateData/);
  assert.match(script, /This replaces all groups and links currently in your grid\./);
  assert.match(script, /formatImportNodeSummary\(sections, "0 groups · 0 links"\)/);
  assert.match(script, /not recognised and will be left out/);
  assert.match(script, /This JSON is not a Tessera or Structured Start Tab export/);
});

test("new tab debounces favicon updates and uses emoji controls", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /setTimeout\(\(\) => \{/);
  assert.match(script, /350\)/);
  assert.match(script, /class="tone-select"/);
  assert.match(script, /class="emoji-shelves"/);
  assert.match(script, /categoryIcons/);
  assert.match(script, /emojiGroupIndex = index/);
  assert.match(css, /\.emoji-shelf button \{[\s\S]+background: transparent/);
  assert.match(css, /\.tone-field \.select-button::after \{[\s\S]+display: none/);
  assert.doesNotMatch(script, /Frequently used/);
});

test("pattern picker previews options with pointer and keyboard", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /pointerenter/);
  assert.match(script, /previewBackgroundPattern/);
  assert.match(script, /"ArrowDown", "ArrowUp", "Home", "End", "Enter", "Escape"/);
  assert.match(script, /closePatternPicker\(\)/);
  assert.match(script, /function placeListbox/);
  assert.match(script, /getBoundingClientRect/);
  assert.match(script, /window\.innerHeight/);
  assert.match(script, /document\.body\.append\(patternPickerList\)/);
});

test("favicons use theme-aware contrast treatment", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /image\.className = "favicon"/);
  assert.match(script, /theme=\$\{faviconTheme\}/);
  assert.doesNotMatch(css, /\.favicon[^}]+drop-shadow/s);
  assert.match(css, /\.favicon-backed/);
  assert.match(css, /--favicon-background/);
  assert.match(css, /\.tile-icon\.favicon-backed \{[\s\S]+--favicon-padding/);
  assert.match(script, /faviconBackgroundEnabled/);
  assert.match(script, /faviconBackgroundLight/);
  assert.match(script, /faviconBackgroundDark/);
});

test("favicon backgrounds are independent by colour scheme", () => {
  const imported = parseImport({
    version: 1,
    sections: [
      {
        id: "section",
        type: "section",
        name: "Section",
        children: [
          {
            id: "link",
            type: "link",
            name: "Link",
            url: "example.com",
            faviconBackgroundLight: true,
            faviconBackgroundDark: false,
          },
        ],
      },
    ],
  });
  assert.equal(firstLink(imported).faviconBackgroundLight, true);
  assert.equal(firstLink(imported).faviconBackgroundDark, false);
});

test("collapsed sections do not retain an empty content area", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /children\.hidden = node\.collapsed/);
  assert.match(script, /setSectionCollapsed\(child, collapsed\)/);
  assert.match(script, /setAllSectionsCollapsed\(false\)/);
  assert.match(script, /setAllSectionsCollapsed\(true\)/);
  assert.match(css, /\.section-content\[hidden\] \{[\s\S]+display: none/);
  assert.doesNotMatch(css, /\.section\.selected \{[\s\S]+box-shadow/);
});

test("overflow menu provides help, project links, and reset", async () => {
  const [html, script, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(html, /Repository/);
  assert.match(html, /Report a bug/);
  assert.match(html, /Request a feature/);
  assert.match(html, /data-icon="chevrons-down"/);
  assert.match(html, /id="fix-favicon-contrast"[^>]+data-icon="contrast"/);
  assert.match(html, /Boost favicon contrast/);
  assert.match(html, /data-icon="rotate-ccw"/);
  assert.match(html, /What is a group\?/);
  assert.match(script, /chrome\.storage\.local\.clear\(\)/);
  assert.match(script, /Reset Tessera\?/);
  assert.match(script, /document\.body\.append\(moreMenu\)/);
  assert.match(script, /moreMenuButton\.getBoundingClientRect/);
  assert.match(script, /toolbar\.classList\.contains\("locked"\)/);
  assert.match(script, /const maximumHeight = 480/);
  assert.match(script, /const gap = 14/);
  assert.match(css, /\.more-menu \{[\s\S]+overflow-y: auto/);
  assert.match(html, /id="fix-favicon-contrast"/);
  assert.match(script, /faviconNeedsBackground/);
  assert.match(script, /createImageBitmap/);
  assert.match(script, /tessera-no-favicon\.invalid/);
  assert.match(script, /colourful \/ visible < 0\.15/);
  assert.match(script, /lowContrast \/ visible >= 0\.85/);
  assert.match(script, /contrast-probe/);
});

test("select controls provide contextual icons and clearer inspector labels", async () => {
  const [html, script] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
  ]);
  assert.match(html, /Inspector layout/);
  assert.match(html, /Inspector position/);
  assert.match(script, /SELECT_ICONS/);
  assert.match(script, /list\.classList\.add\("icon-list"\)/);
  assert.match(script, /setPatternButtonLabel/);
  assert.match(script, /"inspector-mode"/);
  assert.match(script, /"inspector-side"/);
  assert.match(script, /compact: "rows-4"/);
  assert.doesNotMatch(script, /option\.insertAdjacentHTML\("beforeend", icon\("grid"/);
});

test("docked inspector stays open when the canvas is clicked", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /document\.body\.classList\.contains\("inspector-docked"\)/);
  assert.match(script, /event\.key !== "Escape"/);
});

test("settings pane reserves space for its scrollbar", async () => {
  const css = await readFile("dist/newtab.css", "utf8");
  assert.match(css, /\.panel \{[\s\S]+?scrollbar-gutter: stable;/);
  assert.match(css, /\.panel-header::after,[\s\S]+?width: 100vw;/);
  assert.doesNotMatch(css, /\.panel-header \{[^}]+border-bottom:/);
});

test("nested space shares fill while top-level sections fit content", async () => {
  const [html, script, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.doesNotMatch(html, /id="section-height-mode"/);
  assert.match(script, /function shareContext\(node\)/);
  assert.match(script, /\$\{context\.axis\} share/);
  assert.match(script, /name="grow" type="range" min="1" max="6"/);
  assert.doesNotMatch(script, /Fit content/);
  assert.match(css, /\.canvas > \.section \{[\s\S]+?flex: 0 0 auto;/);
  assert.match(script, /if \(!parent\) \{\s+return undefined;/);
  assert.match(css, /\.section-content\.direction-vertical > \*/);
  assert.match(css, /\.section-content > \.section\.collapsed/);
});

test("favicon and emoji controls have spacious aligned layouts", async () => {
  const css = await readFile("dist/newtab.css", "utf8");
  assert.match(css, /\.favicon-panel \{[\s\S]+gap: 18px/);
  assert.match(css, /\.favicon-background-field \.switch-track \{[\s\S]+grid-column: 3/);
  assert.match(css, /\.emoji-picker-toolbar \{[\s\S]+margin-bottom: 14px/);
  assert.match(css, /\.tone-list button \{[\s\S]+place-items: center/);
});

test("normalizes protocol-free URLs and exposes favicon geometry", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /function normalizeUrl/);
  assert.match(script, /name="faviconRadius"/);
  assert.match(script, /name="faviconPadding"/);
  assert.match(css, /--favicon-padding/);
  assert.match(css, /--favicon-radius/);
});

test("dragging uses centralized pointer sorting with an in-layout slot", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /addEventListener\("pointerdown"/);
  assert.match(script, /function updateDragDestination/);
  assert.match(script, /function placeDragSlot/);
  assert.match(script, /function moveNode/);
  assert.match(script, /elementsFromPoint/);
  assert.match(css, /\.drag-slot \{[\s\S]+border: 2px dashed var\(--focus\)/);
  assert.match(css, /\.drag-preview \{[\s\S]+z-index: 10000/);
  assert.doesNotMatch(script, /function bindNodeDrop/);
  assert.doesNotMatch(script, /function bindDropZone/);
  assert.doesNotMatch(script, /function bindRootDrop/);
});

test("icon editor uses source tabs and favicon switch", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /class="icon-heading"/);
  assert.match(script, /class="icon-source-tabs" role="tablist"/);
  assert.match(script, /role="tab" aria-selected=/);
  assert.match(script, /class="field switch-field favicon-background-field"/);
  assert.match(script, /class="switch-track"/);
  assert.match(css, /\.icon-source-tabs button\[aria-selected="true"\]/);
});

test("enhances native selects and exposes background colors", async () => {
  const [html, script, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /function enhanceSelects/);
  assert.match(script, /dispatchEvent\(new Event\("change"/);
  assert.match(css, /\.select-control/);
  assert.match(html, /id="background-color"[\s\S]+type="color"/);
  assert.match(script, /--page-background/);
});

test("locked toolbar keeps its logo and overflow menu", async () => {
  const [html, css] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(html, /class="brand-mark"/);
  assert.match(html, /id="more-menu-button"/);
  assert.match(css, /\.toolbar\.locked #settings/);
  assert.match(css, /\.toolbar\.locked #lock \{[\s\S]+order: 1/);
  assert.match(css, /\.toolbar\.locked \.brand \{[\s\S]+order: 2/);
  assert.match(css, /\.toolbar\.locked #more-menu-button \{[\s\S]+order: 3/);
});

test("locked mode hides link edit actions", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /actions\.hidden = data\.locked/);
  assert.doesNotMatch(script, /data\.locked \? "Edit" : "Open"/);
});

test("anchored toolbar centers within docked canvas", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /const canvasRect = canvas\.getBoundingClientRect\(\)/);
  assert.match(script, /right - left - element\.offsetWidth/);
  assert.match(script, /repositionAnchoredToolbar/);
  assert.match(script, /addEventListener\("resize", repositionAnchoredToolbar\)/);
});

test("new and reset toolbars default to the bottom centre anchor", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(
    script,
    /function setDefaultToolbarPosition\(\) \{\s+toolbarAnchor = "south";[\s\S]+if \(toolbar\.hidden\) \{\s+void chrome\.storage\.local\.set\(\{ toolbarAnchor \}\);\s+return;/,
  );
  assert.match(script, /render\(\);\s+setDefaultToolbarPosition\(\);\s+\}/);
  assert.match(script, /else \{\s+setDefaultToolbarPosition\(\);\s+\}/);
  assert.match(script, /if \(!toolbarAnchor \|\| toolbar\.hidden\) \{\s+return;/);
  assert.match(css, /\.toolbar \{[\s\S]+top: auto;\s+bottom: 12px;\s+left: 50%;/);
});

test("edit mode preserves the toolbar centre", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /const toolbarCenter =/);
  assert.match(script, /toolbarCenter\.x - toolbar\.offsetWidth \/ 2/);
  assert.match(script, /toolbarCenter\.y - toolbar\.offsetHeight \/ 2/);
  assert.match(script, /function positionToolbarAtCenter/);
  assert.match(script, /reference: "center"/);
  assert.match(script, /if \(toolbarAnchor\) \{[\s\S]+repositionAnchoredToolbar\(\)/);
});

test("docked inspector animates toolbar and canvas shifts", async () => {
  const css = await readFile("dist/newtab.css", "utf8");
  assert.match(css, /\.toolbar \{[\s\S]+left 220ms/);
  assert.match(css, /\.canvas \{[\s\S]+margin-left 220ms/);
});

test("toolbar enters straight up from below", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /function animateToolbarEntrance/);
  assert.match(script, /window\.innerHeight - rect\.top/);
  assert.match(script, /removeProperty\("--toolbar-enter-y"\)/);
  assert.match(script, /const toolbarWasHidden = toolbar\.hidden !== false/);
  assert.match(
    script,
    /function finishToolbarReveal\(wasHidden\)[\s\S]+toolbar\.classList\.add\("initializing"\);[\s\S]+positionFloatingElement\(toolbar, toolbarPosition\);[\s\S]+requestAnimationFrame[\s\S]+animateToolbarEntrance\(\)/,
  );
  assert.match(css, /\.toolbar\.initializing \{[\s\S]+transition: none/);
  assert.match(css, /@keyframes toolbar-enter \{[\s\S]+translate: 0 var\(--toolbar-enter-y\)/);
  assert.doesNotMatch(css, /@keyframes toolbar-enter \{\s+from \{[^}]*transform:/);
  assert.doesNotMatch(css, /--toolbar-enter-x/);
});

test("section counter follows actions at far right", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /class="section-actions"[\s\S]+class="section-count"/);
  assert.match(css, /\.locked \.section-count \{[\s\S]+margin-left: auto/);
});

test("composes emoji skin tones into valid sequences", () => {
  assert.equal(applySkinTone("👋", "🏽"), "👋🏽");
  assert.equal(applySkinTone("☝️", "🏽"), "☝🏽");
  assert.equal(applySkinTone("🏋️‍♀️", "🏽"), "🏋🏽‍♀️");
  assert.equal(applySkinTone("😀", "🏽"), "😀");
});

test("infers branded names from link hostnames", () => {
  assert.equal(inferNameFromUrl("https://github.com/example/repo"), "GitHub");
  assert.equal(inferNameFromUrl("https://docs.openai.com/"), "OpenAI");
  assert.equal(inferNameFromUrl("https://my-cool-tool.dev/path"), "My Cool Tool");
  assert.equal(inferNameFromUrl("https://service.example.co.uk"), "Example");
  assert.equal(inferNameFromUrl("not a url"), undefined);
});

test("returning empty state preserves toolbar and background", async () => {
  const [script, css] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/newtab.css", "utf8"),
  ]);
  assert.match(script, /className = "empty-canvas"/);
  assert.match(script, /toolbar\.hidden = false/);
  assert.match(script, /welcome-mode", firstRun/);
  assert.match(css, /\.empty-canvas/);
});

test("rejects imports without sections", () => {
  assert.throws(() => parseImport({ hello: "world" }), /Unsupported JSON format/);
  assert.throws(() => parseImport([]), /No sections found/);
});

test("rejects hostile and malformed imported image data", () => {
  const hostileSvg =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const externalSvg =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.test/a"/></svg>',
    );
  for (const image of [
    hostileSvg,
    externalSvg,
    "data:image/svg+xml,<svg onload=alert(1)></svg>",
    "data:image/png;base64,PHN2Zz48L3N2Zz4=",
    `data:image/png;base64,${btoa("\x89PNG\r\n\x1a\ntruncated")}`,
    "data:text/html;base64,PHNjcmlwdD4=",
  ]) {
    const imported = parseImport({
      version: 1,
      backgroundImage: image,
      sections: [
        {
          id: "section",
          type: "section",
          children: [{ id: "link", type: "link", icon: image }],
        },
      ],
    });
    assert.equal(imported.backgroundImage, "");
    assert.equal(firstLink(imported).icon, "");
  }
});

test("canonicalizes valid image data and enforces persisted URL boundaries", () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==";
  assert.equal(normalizeImageDataUrl(png, MAX_ICON_DATA_URL_LENGTH), png);
  assert.equal(normalizeImageDataUrl(png, png.length - 1), "");
  assert.equal(normalizeImageDataUrl(png, MAX_BACKGROUND_DATA_URL_LENGTH), png);
  const svg =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>');
  assert.equal(
    decodeURIComponent(normalizeImageDataUrl(svg, 10_000).split(",")[1] ?? ""),
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>',
  );
});

test("bounds hostile imported names without changing their text", () => {
  const name = `"><img src=x onerror=alert(1)>${"x".repeat(600)}`;
  const imported = parseImport({
    version: 1,
    sections: [{ id: "section", type: "section", name, children: [] }],
  });
  assert.equal(imported.sections[0]?.name, name.slice(0, 500));
});

test("uses synchronized conflict-safe layout persistence", async () => {
  const [script, persistence] = await Promise.all([
    readFile("dist/newtab.js", "utf8"),
    readFile("dist/persistence.js", "utf8"),
  ]);
  assert.match(script, /chrome\.storage\.onChanged\.addListener/);
  assert.match(script, /navigator\.locks\.request\(STORAGE_LOCK/);
  assert.match(script, /assertStorageFits/);
  assert.match(persistence, /currentRevision !== this\.#revision/);
  assert.match(script, /without overwriting it/);
  assert.match(script, /storageVersion: 1/);
});

test("custom images and imported names are assigned through DOM APIs", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  assert.match(script, /image\.src = node\.icon/);
  assert.match(script, /tileName\.textContent = node\.name/);
  assert.match(script, /setAttribute\("aria-label", `Select \$\{node\.name\}`\)/);
  assert.doesNotMatch(script, /<img src="\$\{node\.icon\}/);
  assert.doesNotMatch(script, /aria-label="Select \$\{escapeHtml\(node\.name\)/);
});

test("enhanced selects use one document listener and clean detached lists", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  const enhanceStart = script.indexOf("function enhanceSelects");
  const enhanceEnd = script.indexOf("function showToast", enhanceStart);
  assert.doesNotMatch(script.slice(enhanceStart, enhanceEnd), /document\.addEventListener/);
  assert.match(script, /select\.dispatchEvent\(new Event\("select-close"\)\)/);
  assert.match(script, /select\.addEventListener\("select-close", close\)/);
});

test("limits imported nesting depth", () => {
  let nested: unknown = { type: "link", ident: "leaf", name: "Leaf", url: "https://example.com" };
  for (let depth = 0; depth < MAX_DEPTH + 4; depth += 1) {
    nested = { type: "sst-panel", ident: `s-${depth}`, header: `S ${depth}`, content: [nested] };
  }
  const imported = parseImport([nested]);
  let node = imported.sections[0];
  let depth = 1;
  while (node?.children[0]?.type === "section") {
    node = node.children[0];
    depth += 1;
  }
  assert.ok(depth <= MAX_DEPTH);
});

function chain(levels: number, leaf?: unknown): SectionNode {
  let inner: SectionNode | undefined;
  for (let level = levels; level >= 1; level -= 1) {
    const section = createSection(`S ${level}`);
    section.children = inner ? [inner] : leaf ? [leaf as never] : [];
    inner = section;
  }
  return inner as SectionNode;
}

function deepestLinkDepth(nodes: ReturnType<typeof parseImport>["sections"]): number {
  const link = createLink();
  link.name = "Deep link";
  let depth = 0;
  const visit = (list: SectionNode["children"], level: number) => {
    for (const node of list) {
      if (node.type === "link" && node.name === "Deep link") {
        depth = level;
      } else if (node.type === "section") {
        visit(node.children, level + 1);
      }
    }
  };
  visit(nodes, 1);
  return depth;
}

test("keeps links inside the deepest section through load, export and import", () => {
  for (const levels of [MAX_DEPTH - 1, MAX_DEPTH]) {
    const link = createLink();
    link.name = "Deep link";
    const sections = [chain(levels, link)];
    const expected = levels + 1;
    assert.equal(deepestLinkDepth(sections), expected);
    assert.equal(nodeDepth(sections, link.id), expected);

    const loaded = parseImport({ version: 1, sections });
    assert.equal(deepestLinkDepth(loaded.sections), expected, `load at ${levels} sections`);

    const exported = JSON.parse(JSON.stringify(loaded));
    assert.doesNotThrow(() => checkImportDepth(exported.sections, "children"));
    assert.equal(deepestLinkDepth(parseImport(exported).sections), expected);
    assert.equal(subtreeDepth(sections[0] as SectionNode), levels);
  }
});

test("still rejects a section on level 17", () => {
  const link = createLink();
  link.name = "Deep link";
  const tooDeep = [chain(MAX_DEPTH + 1, link)];
  assert.throws(() => checkImportDepth(tooDeep, "children"), /exceeds the 16-level limit/);
  assert.equal(deepestLinkDepth(parseImport({ version: 1, sections: tooDeep }).sections), 0);
});

test("keeps links inside the deepest legacy section", () => {
  const legacy = (levels: number) => {
    let node: unknown = {
      type: "link",
      ident: "leaf",
      name: "Deep link",
      url: "https://example.com",
    };
    for (let level = levels; level >= 1; level -= 1) {
      node = { type: "sst-panel", ident: `s-${level}`, header: `S ${level}`, content: [node] };
    }
    return [node];
  };
  assert.doesNotThrow(() => checkImportDepth(legacy(MAX_DEPTH), "content"));
  assert.equal(deepestLinkDepth(parseImport(legacy(MAX_DEPTH)).sections), MAX_DEPTH + 1);
  assert.throws(() => checkImportDepth(legacy(MAX_DEPTH + 1), "content"), /16-level limit/);
  assert.equal(deepestLinkDepth(parseImport(legacy(MAX_DEPTH + 1)).sections), 0);
});

test("help uses the enforced nesting limit", async () => {
  const [html, script] = await Promise.all([
    readFile("dist/newtab.html", "utf8"),
    readFile("dist/newtab.js", "utf8"),
  ]);
  assert.match(html, /id="help-max-depth"/);
  assert.match(script, /helpMaxDepth\.textContent = String\(MAX_DEPTH\)/);
  assert.doesNotMatch(html, /six levels/i);
});

test("restores keyboard focus when panels and the tour change", async () => {
  const script = await readFile("dist/newtab.js", "utf8");
  const close = script.slice(
    script.indexOf("function closePanel"),
    script.indexOf("function faviconUrl"),
  );
  // Item control by id first, then the gear, then something visible in the canvas.
  assert.match(close, /itemControl\(returnId\)/);
  assert.ok(close.indexOf("itemControl(returnId)") < close.indexOf("settingsButton,"));
  assert.match(close, /isVisible/);
  assert.match(
    script,
    /panel\.classList\.contains\("open"\) && !document\.querySelector\("dialog\[open\]"\)/,
  );
  assert.match(script, /renderGuide\(welcome, "back"\)/);
  assert.match(
    script,
    /id="guide-status" class="visually-hidden" role="status" aria-live="polite"/,
  );
  assert.match(
    script.slice(script.indexOf("data-welcome='create'")),
    /addSection\(\);\s*panel\.querySelector\("input\[name=name\]"\)\?\.focus\(\)/,
  );
});
