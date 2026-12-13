# Design system and app shell

The redesign foundation: detail levels, the navigation model, the header search, the setup wizard and
the design-system components. Page redesigns build on this. Read the "Checklist for a page" section
before changing a page.

## Detail levels

Three levels. **Basic** is the default for new installs. **Advanced** shows everything. **Debug** is a
separate switch that only counts while Advanced is on.

- Stored in data.json settings as `uiLevel: 'basic' | 'advanced'` and `uiDebug: boolean`.
- The older `uiMode` is still read: `'simple'` means Basic, `'advanced'` means Advanced, and a file
  with neither means Advanced, so the owner's install keeps its full interface. The new fields win.
- Logic lives in `src/shared/levels.ts` (`effectiveLevel`, `levelAllows`, `levelPatch`), tested in
  `tests/levels.test.ts`.
- In React, `useLevel()` (`src/renderer/src/levels.tsx`) gives `level`, `allows(min)`, `setUiLevel`,
  `setDebug` and `raiseTo(level)`. `<Level min="advanced">...</Level>` renders its children only at
  that level or above.
- The switch is in the sidebar footer (in the section panel in the rail layout) and in Settings.

Rule of thumb:
- **Basic**: what a player needs to get going and fix the common problem. Plain words.
- **Advanced**: tuning, per-game details, numbers, extra pages.
- **Debug**: logs, raw values, diagnostics, internal ids. Nothing a player needs.

## Navigation

One model, `src/shared/nav.ts`, drawn two ways (`settings.navLayout`):

- `grouped` (default): one sidebar with group headings (layout B).
- `rail`: a narrow rail of groups plus a panel listing the chosen group's pages (layout A).

The person picks the layout in Settings › Theme and look or in the wizard. It switches live.

| Group | Pages (level) |
| --- | --- |
| Play | Dashboard (basic), Games (basic), Library (advanced) |
| Performance | Game boost (basic), Network (basic), Bypass (basic) |
| Display | Screen (basic), Overlay (basic), Crosshair (basic), Gamma light (advanced) |
| Sound | Audio (basic) |
| Devices & health | Battery (basic), Doctor (basic), Tools (advanced), Sessions (advanced) |
| footer | Settings |

Notes:
- Every `PageId` is placed exactly once. `microphone` and `sounds` are aliases of `audio`.
- Basic hides the Advanced pages. A hidden page is still reachable from the search. While it is open,
  it is listed in its group.
- `tests/nav-model.test.ts` checks all of this.

**To add a page:** add its id to `PAGE_IDS`, place it in one group of `NAV_GROUPS` with a `min` and an
icon (`components/nav-icons.ts`), and add `shell.nav.<id>`, `ui.search.page.<id>` and
`palette.keywords.<id>` in both languages.

## Search

The header search is always visible. Ctrl+K focuses it. It replaces the old Quick find palette.

**What it searches:**
- **Settings**: from the registry, with a breadcrumb such as "Settings › Theme and look".
- **Features**: actions from the registry.
- **Pages**: every page in the navigation model.
- **Games**: the person's games.

**Results:**
- Grouped in that order. The arrow keys move, Enter opens, Esc closes.
- Choosing a setting opens its page, scrolls to the element and highlights it.
- Matching and ranking live in `src/shared/search.ts`, tested in `tests/search.test.ts`.

**Levels in the search:**
- A result up to one level above the current level is listed with a tag (Basic finds Advanced, and
  Advanced finds Debug).
- Choosing a tagged setting or feature first asks to turn that level on.
- Pages and games open directly.

### Registering a setting or feature

Add the entries in `src/renderer/src/search/`. Either add them to `entries.ts` or create a file per
page and import it from `index.ts`.

```ts
registerSearch([
  { kind: 'setting', id: 'overlay.look', page: 'overlay', title: 'overlay.look.title',
    crumbs: [], keywords: 'ui.kw.overlayLook', min: 'basic', anchor: 'overlay.look' },
  { kind: 'feature', id: 'act.overlay', page: 'overlay', title: 'ui.search.act.overlay',
    crumbs: [], keywords: 'ui.kw.overlayAct', min: 'basic',
    action: (c) => c.run(c.t('shell.nav.overlay'), () => c.invoke('overlay:toggle')) }
])
```

**Fields:**
- `id` must be unique. A duplicate throws.
- `title` and `crumbs` are i18n keys.
- `keywords` is an i18n key whose text is a comma-separated list, in en and tr. The English list is
  searched in Turkish too.
- `anchor` is the element to scroll to. Put `searchId="overlay.look"` on its `Card`, `SettingRow`,
  `Tile`, `BigToggleCard` or `SectionHeader`, or put `data-search-id` on any element.
- `audioTab` opens a tab on the Audio page.

**Context:** a feature's `action` gets `invoke`, `go`, `run`, `t`, `raiseTo` and `openWizard`.
Errors go through `run`, which shows an error toast.

**Checked by `tests/search.test.ts`:**
- every key exists in both languages;
- every id is unique;
- every anchor appears on a page.

## Setup wizard

`components/Wizard.tsx`, with its logic in `src/shared/wizard.ts` (`tests/wizard.test.ts`).

**Steps:**
1. Language
2. Look (theme and layout, with a live preview)
3. Level
4. Requirements (VB-Cable, admin helper, Zapret only if needed, LibreHardwareMonitor info)
5. Games (detect, then tick)
6. Startup (start with Windows, mic auto-start)
7. Done (summary, with "finish later" links)

**Controls:** every step can be skipped. There are progress dots and Back / Next. Esc closes the
wizard. The step installers reuse the existing ones: `DependencyCard`, `helper:install`,
`library:createProfile`, `mic:saveApp` and the new `app:setStartWithWindows`.

**What guide.json remembers:** `wizard: 'done' | 'skipped' | 'banner'`.

| Situation | Shown |
| --- | --- |
| New install | The wizard, once |
| Existing install (used the old tour or Set up card, or data.json from before the levels) | A banner on the page, which the person can dismiss. Never the wizard itself. |
| Safe mode | Nothing, unless `VIZOR_SHOW_WIZARD=1` |

The wizard can be opened again from Settings › Setup wizard, or by searching "setup".

## Design tokens

Use the theme variables only. Never hard-code a colour, so every one of the 14 themes, both contrast
modes, Soft and HUD, and every size keeps working.

**Variables set for every theme** (`designVars` in `src/shared/themes.ts`, applied in `appearance.ts`):

| Variable | What |
| --- | --- |
| `--surface-card` | the card surface |
| `--edge-control` | outline of inputs, switches, segmented controls; ≥ 3:1 against the card and the page |
| `--edge-card` | outline of cards and tiles; ≥ 1.5:1 against both, a visible step |

`tests/design-edges.test.ts` checks the ratios for every theme in both modes.

**Other variables:**
- Text: `--text`, `--text-muted`, `--text-faint`
- Accent: `--accent`, `--accent-strong`, `--accent-soft`
- State: `--ok`, `--warn`, `--danger`
- Shape and type: `--radius`, `--radius-lg`, `--font-display`
- Shell: `--header-h`, `--sidebar-w`, `--rail-w`, `--section-w` (`components/shell.css`)

**HUD style:** new surfaces that should get the bevelled corners go in the HUD list at the end of
`components/ds.css`.

## Components

All of these are in `components/ds.tsx` (`ds.css`). Every one takes `min` (a detail level; below it,
nothing is rendered) and `searchId`.

| Component | Use |
| --- | --- |
| `SectionHeader` | heading above a group: `title`, `sub`, `actions` |
| `TileGrid` + `Tile` | big number tiles: `label` (small capitals), `value`, `hint`, `chip`, `icon`; a button when `onClick` is set (give it `ariaLabel` if the label is not enough) |
| `BigToggleCard` | one feature on or off: `title`, `desc`, `checked`, `onChange`, `icon`, `disabled`, `details` (folded) |
| `StatusChip` | small state label, `tone`: on / off / ok / warn / danger / info |
| `LevelTag` | "Advanced" / "Debug" marker |
| `SettingRow` | one setting line: `title`, `desc`, the control as children |

`Card` (`components/ui.tsx`) also takes `searchId`.

## Accessibility

- Controls are real `<button>`s and inputs. Never use a clickable `div`.
- Icon-only buttons need an `aria-label`.
- Focus must stay visible. The global `:focus-visible` ring comes from styles.css.
- Text must be ≥ 4.5:1 against its background. Control edges must be ≥ 3:1 (`--edge-control`).
- Every string goes through i18n, in en and tr with the same keys. Turkish uses "siz".

## Checklist for a page

1. Mark every Advanced or Debug part: `<Level min>` or the component's `min`. Basic should fit on one
   screen for the common job.
2. Register the page's settings and features in the search (above). Add `searchId` to each anchor.
3. Use `SectionHeader`, `Tile`, `BigToggleCard`, `StatusChip` and `SettingRow` where they fit. Use
   only the theme variables.
4. Check the page in at least one light theme, one dark theme, HUD, and Large size.
5. Run `pnpm typecheck`, `pnpm lint` and `pnpm test`. Screenshots:
   `node scripts/foundation-screenshots.mjs`, after `pnpm build:app`.

## Integrated page redesign

Warm Stone (`warm-stone`) is the default for new profiles. Existing profiles keep their saved theme. Its medium-tone surfaces remain fixed in both contrast modes; text and notice tint strength adapt to meet the same contrast checks. The shared approved Visor V geometry lives in `src/shared/brand.ts`; `pnpm icons` generates the app, tray and SVG assets.

Each group registers controls in `search/entries-{play,perf,display,sound,devices,settings}.ts`. Search can select the Screen, Network, Tools and Doctor sections as well as Audio tabs, and opens native details before focusing a control. Card, Field and SwitchRow now accept a detail level and search anchor.

Basic emphasizes everyday actions. Advanced adds tuning and histories; Debug adds logs and raw values. Screen separates resolution controls from picture controls, background-app selection opens in a dialog, Doctor puts failing checks first, and Settings puts language/detail level/setup before the helper controls.

`pnpm screenshots` builds and runs `scripts/redesign-screenshots.mjs` against temporary data and a fixture game library. It captures Basic and Advanced in Warm Stone, a light theme and large HUD, plus the Audio sections, navigation, search and wizard. It never uses the installed profile.

## Page layout (2.4.43)

Every page is built from the same few parts, taken from the Game boost page: a header, an optional hero
card, uppercase sections with one line under them, and cards. The parts live in
`components/layout.tsx` (`layout.css`) and are exported from `components/ds.tsx`, so a page imports
everything from `'../components/ds'`. The rules behind them (text diet split, sub-navigation) are in
`src/shared/layout.ts`, tested in `tests/layout.test.ts`.

| Component | Use |
| --- | --- |
| `Page` | the page frame (`.page` + the container the grids measure). Use it instead of `<div className="page">`. |
| `PageHeader` | `title`, `description` (one line), `actions` (right) |
| `PageHero` | the big card at the top: `label` (landmark name), `tone` accent/ok/warn/danger, `icon` or `visual`, `eyebrow`, `title`, `status` (a chip), `actions` (right column), children (a line or two). `compact` is a one-line hero. |
| `Section` | a group: `title` (shown in capitals with an accent mark), `sub` (one line), `actions`, `min`, `searchId` |
| `CardGrid` | cards side by side, `columns` 1/2/3; fewer columns as the *page* gets narrow (container query). `className="span-all"` on a card takes the full row. Cards in a row share its height. |
| `Rows` | setting rows in a card with a divider between them |
| `SettingRow` | `title`, `desc` (one short line), `more` (long explanation behind "More"), or `help` (an existing long text: first sentence shown, the rest folded), `extra` (warning under the row, full width), the control as children (right-hand column) |
| `More` | the "More" disclosure (native `<details>`; a search hit inside opens it) |
| `HelpLine` | an existing long text as one line + "More", outside a SettingRow |
| `TileGrid` + `Tile` | as before; `Tile` now has `active` (accent glow) and shows its icon in a badge; `TileGrid columns="auto"` fits 5+ tiles in one row |
| `SubNavViews` | a page with several groups: left sub-navigation (tabs on top when narrow), one group at a time. `views: { id, label, sub, icon, min?, content }[]`, `page`, `label`, `initial`. |

**Tokens** (`layout.css`): spacing `--space-1`…`--space-6` = 4/8/12/16/24/32 px. Cards on a layout page
use `--card-pad` (24 px) and `--card-radius` (`--radius-lg`). Sections are 32 px apart, a section head is
12 px above its content, cards in a stack 16 px apart. Theme variables only, as everywhere.

**Alignment:** every control (switch, picker, hotkey field, button) sits in the right-hand column of its
row, so their right edges line up down the card. Pickers never wrap into a column; hotkey fields are
240 px wide. Put an optional button (Clear) left of the field, not right of it.

**Sub-navigation and the search:** every group of a `SubNavViews` stays mounted; the others are `hidden`
and marked `data-reveal-view`. When a search result's anchor is in a hidden group, `search/highlight.ts`
sends `vizor:reveal-view` to it and the group opens before the scroll and highlight. So anchors need no
extra field. The chosen group is kept per page in `search/tabs.ts`: a search entry's `tab`, or
`requestSearchTab('settings', 'general')` before `go('settings')`, opens a given group.

### Text diet

- **Basic: one short line per setting at most** (≤ 90 characters, one sentence). The longer explanation goes
  behind "More" (`SettingRow more` / `help`, `HelpLine`, `More`) or only into Advanced.
- Section subtitles and page descriptions: one line.
- Do not repeat the same sentence: a safe-mode note said once per card, not on every row.
- `splitHelp(text)` (`src/shared/layout.ts`) does the split for an existing text; `isShortLine(text)` checks
  a new one. `tests/layout.test.ts` checks every `…Desc`/`…Sub` text of the `layout` area in both languages.

### Settings groups

General (language, level, setup wizard, admin helper) · Appearance (theme, winter themes and snow,
navigation layout, text and size) · Notifications · Startup & tray · Hotkeys · Integrations (OBS, CS2 kill
clips, Vex link) · Data & backup · Updates · Advanced (Advanced level: network monitoring, never touch,
Zapret folder, Debug diagnostics) · About. Ids: `general appearance notifications startup hotkeys
connections data updates advanced about`. A new setting goes into one of these views in
`pages/Settings.tsx`.

### How to convert a page

1. Replace `<div className="page">` + `PageHead` with `<Page>` + `<PageHeader title description>`. Cut the
   description to one line.
2. If the page has one main status or action, put it in a `PageHero` (tone from the state; main button in
   `actions`). One hero per page, at the top.
3. Group the rest into `Section`s (title + one-line `sub`). Typical order: everyday actions, live state,
   options, then `min="advanced"` sections (tuning, history), then Debug.
4. Cards side by side: `CardGrid columns={2|3}` instead of `grid cols-2/3`; full-width cards get
   `className="span-all"`. A section with one card needs no grid.
5. Inside a card: `Rows` + `SettingRow` per setting (control as children). Swap `SwitchRow` for
   `SettingRow` + `Switch` where the text is long. Apply the text diet: `desc` one line, the rest in
   `more`/`help`. A card title that only repeats the section title can go.
6. Keep every `searchId` / `data-search-id` (the search test checks them); move them with the element.
7. Check the page in dark, light, Warm Stone and Turkish (screenshots with your page's script, see
   `scripts/layout-screenshots.mjs`), look at alignment and text length, and fix before you finish.

### Converted pages: Games, Network, Bypass (pplay)

- **Games**: a "Now playing" hero (Add game on the right), then "Your games" with the filter as the section's
  action. Every game is a card; an open game shows blocks with `GameBlockHead` (`pages/pplay/GameBlockHead.tsx`,
  the Section look one step smaller): Boost, When the game starts, When I play this game, NVIDIA driver
  settings, More options. Inside a block, `<div className="pplay-fields">` turns existing `Field`s (label,
  control, hint) into setting rows with the control in the right-hand column (`games.css`); pass long hints as
  `hint={<HelpLine text={…} />}`.
- **Network**: "Fix my connection" is the hero. Basic: Your connection (status + DNS) and While you play
  (downloads). Advanced: a `SubNavViews` with the six groups; only the open group's content is mounted, so the
  live ping and the quality monitor still measure only while their group is on screen.
- **Bypass**: the selected profile's state with Start / Stop is the hero; then Start automatically, Profiles
  and (Advanced) Zapret in the app as sections.
- Screenshots: `node scripts/pplay-screenshots.mjs [--before]` after `pnpm build:app`.
