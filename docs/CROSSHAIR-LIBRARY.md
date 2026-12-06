# Crosshair library and share codes

What other features (for example per-game profiles) can rely on when they pick a crosshair. The
crosshair page itself is described in the code: `pages/Crosshair.tsx` and `pages/crosshair/`.

## Where crosshairs live

- **Saved crosshairs**: `data.json` → `crosshairs: UserCrosshair[]` (at most 100). A
  `UserCrosshair` is `{ id, name, spec }` (`src/shared/crosshair-schema.ts`). No separate data file.
- **Built-in presets**: `STOCK_CROSSHAIRS` in `src/shared/crosshair-presets.ts`. Ids start with
  `stock-`. They ship with the app, are never written to `data.json`, and cannot be renamed or
  deleted.
- Ids are stable: renaming keeps the id. A saved id matches `^[a-z0-9][a-z0-9-]{0,63}$` and never
  starts with `stock-`.

## API

### List

| Where | Call | Returns |
| --- | --- | --- |
| Renderer | `invoke('crosshair:list')` | `CrosshairLibraryEntry[]` |
| Main / shared / tests | `listCrosshairs(data.crosshairs, t)` (`src/shared/crosshair-library.ts`) | the same |

```ts
interface CrosshairLibraryEntry {
  id: string        // 'stock-…' or the saved crosshair's id
  name: string      // stock names follow the app language
  stock: boolean
  spec: CrosshairSpec
}
```

Order: the saved crosshairs in the order they were made, then the built-in presets. In the renderer
the same data is also on `useApp().data.crosshairs` (saved only), which updates live.

### Get one by id

`getCrosshair(data.crosshairs, id, t)` returns one `CrosshairLibraryEntry`. It raises
`The crosshair "<id>" no longer exists …` when no crosshair has that id. It never substitutes
another crosshair.

### Apply one by id

| Where | Call | Effect |
| --- | --- | --- |
| Renderer | `invoke('crosshair:show', id)` | Shows that crosshair on the screen now (manual; stays until hidden). |
| Main | `crosshairService.showPreset(id, 'manual')` | Same. |
| Main, for a game | `crosshairService.showPreset(id, 'game', game)` | Shown for that game; hidden again by `gameExited(game)`. |
| Main | `crosshairService.hide()` / `invoke('crosshair:hide')` | Hides it. |

All of these raise a sentence (and set `status().crosshair.error`) when the id does not exist or the
window cannot be shown. Nothing falls back to another crosshair or another display.

To make a crosshair the default for the hotkey and tray:
`invoke('settings:update', { crosshair: { ...settings.crosshair, defaultPresetId: id } })`. The store
refuses an id that does not exist.

### Change the library

| Call | Effect |
| --- | --- |
| `invoke('crosshair:save', { id, name, spec })` | Adds, or replaces the one with the same id (rename = same id, new name). |
| `invoke('crosshair:delete', id)` | Deletes a saved crosshair. Stock ids are refused. |

### What already exists for games (do not duplicate)

v2.4.36 already stores a per-game choice: `GameProfile.crosshair = { presetId, show }`. When a game
with a strong program-name match starts and `show` is true, the controller calls
`crosshairService.gameStarted(game)`, which shows `presetId`. The store refuses `show: true` for an
id that does not exist. A per-game profile feature should read and write that field, or replace it
deliberately; the crosshair library does not do any per-game switching of its own.

## Share codes

```
VIZOR-XH1-<base64url(body + CRC-16)>
```

- `XH` = crosshair, `1` = format version. `GCC-XH1-` (the old app name) is read too.
- `body` is a fixed 19-byte record (style, arm length, thickness, gap, flags, outline thickness,
  dot size, opacity × 100, scale × 100 as 16 bits, rotation as 16 bits, colour RGB, outline colour
  RGB, grid size) followed by the grid cells as bits. See `encodeSpec` in
  `src/shared/crosshair-codes.ts`.
- CRC-16/CCITT-FALSE over the body catches a mistyped or cut-off code.
- A typical code is 44 characters (up to about 80 with a 15 × 15 grid).

Decoding (`crosshair:decode`, main process) is all or nothing: the code is checked for its prefix,
its version, its characters, its length and its checksum, then the decoded crosshair is validated
with the same zod schema as saved data. Any failure raises one sentence in the app language that
says what is wrong; out-of-range values list every field that is wrong. A code with a newer format
version (`VIZOR-XH2-…`) is refused with "made by a newer version of the app". Nothing is saved or
shown until the person presses Save or Show.

`crosshair:decode` also accepts the text of an exported crosshair file
(`{ format: "vizor-crosshair", version: 1, name, spec }`). Files exported before the rename (`"gcc-crosshair"`) are read too.

## On the Crosshair page

| Level | Shows |
| --- | --- |
| Basic | "Make your own" (below). The library tiles (saved, then built-in) with a live preview, show, make default, copy code, duplicate, rename, delete; the paste field, which decodes into a preview with a name field and "Save to my crosshairs". |
| Advanced | Replaces "Make your own" with the designer. Adds the designer, "Open in the designer", copying the designer's code and saving it as a file, plus the existing native-format helpers and settings. |
| Debug | Adds the decoded code as JSON and each tile's id. |

### Make your own (Basic)

`pages/crosshair/BasicMaker.tsx`, logic in `src/shared/crosshair-basic.ts`. A shape (dot, cross, cross
with gap, circle, T), a size, a thickness (not for the dot, whose size is its side) and a colour (six
swatches plus the theme's accent), with a live preview, a name, "Save to my crosshairs" and "Show on
screen".

- `basicSpec(choice)` returns an ordinary `CrosshairSpec`, built from `DEFAULT_CROSSHAIR_SPEC` (outline
  on, opacity 1, scale 1). There is no second format: it is saved with `crosshair:save`, shown with
  `crosshair:preview`, and shares as a normal `VIZOR-XH1-` code. Out-of-range values raise; nothing is
  clamped silently (the UI keeps the size in range when the shape changes, with `clampBasicSize`).
- Sizes (pixels): dot 1-12, the others 2-20 (arm length, or the circle's radius). Thickness 1-6. The open
  cross and the T get a gap of about two thirds of the size.
- Every change becomes the page's current design, so a design on screen follows the edits, and switching
  to Advanced opens it in the designer.
- The card is Basic only; Advanced has the designer instead. In the search it is a feature listed while
  the level is Basic.

Tests: `tests/crosshair-basic.test.ts` (every shape at both size and thickness extremes, with every
swatch and every theme's accent: a valid spec that round-trips through a share code and fits the preview),
`tests/crosshair-xhaircode.test.ts`, `tests/crosshair-codes.test.ts`,
`tests/crosshair-ipc-store.test.ts`.
