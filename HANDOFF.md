# Vizor handoff

Written 2026-12-13 from four past conversations plus a read-only check of this repo. Nothing was fetched,
built or run for this document (except `node scripts/version-points.mjs` without `--write`, which only reads
`git log`). Where a conversation and the repo disagree, the repo is stated and the difference is named.
`UNVERIFIED` marks what could not be checked locally.

Times: conversation times below are UTC as recorded; the owner's clock is UTC+3. Git times are local (+03:00).

## 1. What this project is

- **Vizor** is a Windows 11 desktop app for gamers: game boost, DPI bypass (Zapret), network checks, in-game
  overlay, crosshair, gamma/screen controls, microphone and audio tools, PC health (Doctor), sessions.
  Electron + React + TypeScript, built with electron-vite and pnpm. UI in English and Turkish.
- **Names.** It was "Game Control Center" (**GCC**) until 2026-12-06, then renamed **Vizor** everywhere
  (package `vizor`, appId `com.fadiraad.vizor`, helper task "Vizor Helper", data folder `%APPDATA%\vizor`).
  The local folder is still `C:\Claude code free\game-control-center` (spaces in the path: quote it).
- **GitHub.** `origin` is `https://github.com/0xmortuex/vizor.git`. The conversations and older notes say
  `0xmortuex/game-control-center`; the repo was renamed (commit `6ccb84b`, 2026-12-07, "Point the updater and
  links at the renamed vizor repo"). The updater feed in `electron-builder.yml` is `0xmortuex/vizor`.
- Three engine executables (mic, filter, voice) are built in other, private local projects and only staged here.

## 2. State right now (verified from the repo, 2026-12-13)

| Item | Value |
| --- | --- |
| Branch | `vizor-merge` (this is the working and release branch) |
| HEAD | `78c3f4e` 2026-12-13 14:22 "Doctor: fix buttons keep their width; Explain this lines up under the text. Refresh Display/Sound screenshots" |
| `package.json` version | `2.4.43` (name `vizor`, productName `Vizor`) |
| Working tree | clean: `git status --short` prints nothing; no stashes |
| vs `origin/vizor-merge` | ahead 36, behind 0 |
| vs `origin/main` | ahead 36, behind 0 (`origin/main` = `origin/vizor-merge` = `23ef244` "Vizor 2.4.41") |
| Local `main` | stale: `a8cb425` (2026-12-01), 183 behind `origin/main`. Do not release from it. |
| Tags | `v2.1.94`, `v2.4.35` … `v2.4.41`. **No `v2.4.42`, no `v2.4.43`.** `git describe` = `v2.4.41-36-g78c3f4e` |
| Remote refs | from the last push/fetch on 2026-12-07; not fetched for this document |

Last commits (newest first):

```
78c3f4e 12-13 14:22 Doctor: fix buttons keep their width; Explain this lines up under the text. Refresh Display/Sound screenshots
5502957 12-13 14:08 Vizor 2.4.43
5ab6d58 12-13 12:09 Merge phealth: Doctor, Battery, Tools, Sessions, Library, Gamma in the new layout
75b7646 12-13 11:41 Merge pdisplay: Screen, Overlay, Crosshair in the new layout
3eeab5f 12-13 11:41 Merge pplay: Games, Network, Bypass in the new layout
f39c45e 12-13 11:34 Merge psound: Audio page in the new layout
a9a4e3f 12-13 11:12 Merge layout: page layout system, Settings with groups, new Dashboard
9c05418 12-13 10:38 Merge pivottools: resolution 15 s confirm, stretch presets, eye-protection hotkey, hotkeys paused in Valorant, This PC hardware card
c0e2c88 12-08 09:20 Vizor 2.4.42
23ef244 12-07 22:30 Vizor 2.4.41   <- origin/main, origin/vizor-merge, tag v2.4.41
```

Unpushed and unpublished work:

- All 36 commits after `23ef244` exist only on this PC: the 2.4.42 work (2026-12-08) and everything from today.
- A 2.4.43 installer exists locally: `dist\vizor\Vizor-Setup-2.4.43.exe` (224,835,465 bytes, 2026-12-13 14:36,
  i.e. 14 minutes after HEAD), with `latest.yml` (version 2.4.43) and the blockmap. `dist/` is git-ignored.
  That it was built from HEAD is inferred from the times and the clean tree, not proven.
- `dist\vizor\Vizor-Setup-2.4.42.exe` (2026-12-08) also exists. `CHANGELOG.md` has no 2.4.42 entry: the
  2.4.43 commit (`5502957`) folded those notes into the 2.4.43 entry. So 2.4.42 looks never released.
- Installers 2.4.37 to 2.4.41 each have a `.sha256` file beside them; 2.4.42 and 2.4.43 do not.
- Whether a GitHub release for 2.4.42 or 2.4.43 exists: UNVERIFIED (no network used). Everything local says no.
- 131 local branches, 113 without an upstream; 54 git worktrees (`C:\Claude code free\game-control-center-wt\*`
  from October, `C:\Claude code free\vizor-wt-m-*`, `vizor-wt-n-pivottools`, `vizor-wt-o-*` from this week).
  All `vizor-*` branches are merged into `vizor-merge`.

## 3. History

### 3.1 Conversation 1: microphone error (Claude Code, 2026-11-17, 17:49 to 17:53 UTC)

- **Asked:** a screenshot of a microphone Start error, "how to solve this".
- **Root cause:** PortAudio error `-9993`. The microphone and the output were on two different Windows audio
  systems and the engine opens both in one stream. Saved settings then: microphone
  `[Windows DirectSound] Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)`, send-to
  `[Windows WASAPI] CABLE Input (VB-Audio Virtual Cable)`, hear-yourself `[Windows WASAPI] Kulaklıklar (...)`.
  All three need the same prefix.
- **Why it happened:** Windows renamed the mic from "Mikrofon (...)" to "Kulaklık Mikrofon Bölümü (...)", the
  saved name was "not found", and the DirectSound entry got picked instead of the WASAPI one.
- **Done:** read-only diagnosis only. Settings files were `mic.json` / `mic-engine.json` in
  `%APPDATA%\game-control-center` (now `%APPDATA%\vizor`). The engine's device list was queried on a copy of
  the settings. Start was not tested because it would have sent the mic into a live call.
- **Ended:** owner said "then doesnt work"; the saved mic was still DirectSound. Told to pick
  `[Windows WASAPI] Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)`. No confirmation in that conversation.
- **Note:** the settings file cannot be edited while the app runs (the app overwrites it).

### 3.2 Conversation 2: sidebar and audio helpers (Claude Code, 2026-11-28, 17:27 to 19:01 UTC)

- **Asked:** same `-9993` error again (this time mic WASAPI, send-to DirectSound; fix was picking
  `[Windows WASAPI] CABLE Input (VB-Audio Virtual Cable)`, which worked). Then: "I always get confused, put
  some things in the app", and reorganise the many sidebar buttons.
- **Done, audio:** a warning with a Fix button when mic and "Send your voice to" are on different audio
  systems; unusable devices greyed out under "Cannot be used with this microphone"; plain text for `-9993`.
  Logic in `src/shared/mic.ts` and `src/shared/friendly.ts`.
- **Done, sidebar (three rounds):** 14 buttons to Dashboard plus 4 folding categories with icons; owner said
  still too many, so six favourites (Dashboard, Games, Audio, Bypass, Overlay, Settings) plus one "More";
  then a star on hover to choose favourites, saved as `navFavourites` in `data.json`.
- **Builds:** `pnpm build` twice, each only after the owner quit the app from the tray and said "build".
  Previous build kept as `dist\win-unpacked.prev-20261128` (still on disk). Version was `0.1.0`.
- **Ended:** second build done, nothing committed, packaged build not launched by the assistant.
- **Repo now differs:** the favourites sidebar is gone. `navFavourites` survives only in
  `src/shared/schemas.ts:143`; navigation is now grouped (Play, Performance, Display, Sound, Devices & health)
  with an optional icon rail, per README and `docs/DESIGN.md`.
- **Not done then:** page-by-page simplification ("Settings first" was offered); a check for "Hear yourself"
  on a different audio system; the Fix button's matching for `[MME]` devices was covered by tests only.

### 3.3 Conversation 3: first releases, Turkish, new users, boost (Claude Code, run from `C:\Claude code free`, 2026-11-30 18:18 to 2026-12-01 14:59 UTC)

- **Asked, in order:** "do releases for GCC"; show battery and "add turkish language for every single word";
  offer downloads for missing tools and scan for new-user gaps; make boost "actually affect"; clean up.
- **v2.1.94 (2026-11-30):** first release ever. Built in a clean worktree of `origin/main`
  (`C:\Claude code free\gcc-release`, since deleted). Version from the new `scripts/version-points.mjs`:
  306 commits = 196 features, 62 fixes, 48 upkeep = 2194 points = 2.1.94. Commit `84f7287` on `main`.
  Public release with a 166 MB installer and its SHA-256 in the notes.
- **Battery:** the owner's uncommitted battery/taskbar/mic work was committed on `battery-taskbar` and merged
  to `main` (`66f5f0c`).
- **Turkish:** foundation on `i18n-foundation` (language switch, catalogs in `src/shared/i18n/{en,tr}/`, a
  test that fails when an English text has no Turkish, `docs/I18N.md`). Areas translated by agents on
  `i18n-g1` … `i18n-g7`, terms unified on `i18n-terms` (`533c533`).
- **New users:** `newuser-helper` (`ad8f29e`): the admin helper sets up without Zapret (before, it was locked
  to the fingerprint of `winws.exe` at setup, `src/main/helper/install.ts:29`, so a new user lost FPS, boost,
  DNS, throttling and disk scan too); fresh installs no longer get the owner's `C:\zapret-v72.10` folder or
  Roblox setup, Roblox is an "Add Roblox preset" button. `newuser-downloads` (`0709866`): pinned Zapret
  v72.13 download with SHA-256 checks of the zip and its 4 files plus an antivirus warning, VB-Cable guided
  install, buttons for Ollama and the Windows speech pack.
- **v2.4.35 (2026-12-01):** everything combined on `next`, released from `70d73f7`. Checks: 2,926 tests,
  typecheck, lint, a safe-mode walk of every page in English and of 15 pages in Turkish at 3 sizes.
- **Boost upgrade:** Setup checks card (`boost-setup-checks`, `c980a8a`; files under `src/main/setup/`,
  `src/renderer/src/components/SetupChecksCard.tsx`) and Quick test (`boost-quick-test`, `ee377ba`; 8 parts,
  7 min 20 s, one-sentence verdict). On `main` as `ec0940b`; 2,986 tests passed.
- **Overlay bug found from the owner's screenshot:** the overlay showed
  `Could not read the language setting: IPC 'i18n:get' refused`. Cause: only the main window may call IPC;
  the overlay and the battery taskbar bar asked for the language and were refused. Fix `a8cb425`: main sends
  those windows the language when they open. v2.4.35 shipped with the bug.
- **Ended:** a rebuilt app was started for the owner (2026-12-01 14:59 UTC). The assistant asked for a
  screenshot of the Setup checks card; none came. Setup checks and Quick test were never confirmed in a real game.
- All commits named above are ancestors of `vizor-merge` (checked).

### 3.4 Conversation 4: redesign, rename to Vizor, v2.4.36 (Codex, 2026-12-06, 12:02 to 14:30 UTC)

- **Asked:** continue a page redesign from a pasted brief (six page branches, `docs/DESIGN.md`); then rename
  to Vizor, a new default theme, a logo; Turkish TTS voices; a simpler Games page; publish to GitHub.
- **Done:** six redesign branches merged into `vizor-merge`; search can open tabs and folded sections (152,
  later 154 registered destinations checked); GPL-3.0 `LICENSE` added; all names changed to Vizor at once;
  default theme **Warm Stone** for new profiles (chosen in `docs/theme-picker.html` after "all your options
  are either too dark or too bright"); logo 1 "Visor V" (`src/shared/brand.ts`, `pnpm icons`); 96 new
  screenshots; README rewritten.
- **Turkish TTS:** the voice "Microsoft Tolga" was already installed; Vizor showed only names. Added language
  labels and an English/Turkish selector.
- **Games page:** full-width rows, a Boost button per row that applies at once and says why it is disabled
  ("Start this game to boost it"), expand for boost presets (Safe, Competitive, custom), bypass, overlay;
  crosshair and automatic boosting under "More options". Preview: `docs/games-redesign-preview.html`.
- **Fixes found on the way:** button styles overrode `hidden`, so Advanced helper buttons showed in Basic;
  the `boost-real-dummies` test assumed Normal priority, now it checks the process returns to its own
  starting priority.
- **Build problem:** the standard build hit a lock on `dist/win-unpacked` (the owner's running app), so the
  installer was built into a separate folder. The repo now builds into `dist/vizor` for that reason
  (comment in `electron-builder.yml`).
- **Ended:** "publish vizor to GitHub": `main` updated (it was 35 commits behind), README, description, and
  release **v2.4.36** published as latest with a verified checksum. Private engine source stayed local.
  The conversation names local commits `7cfbf72` and `be7b4ec`; the tag `v2.4.36` points at `88dc505`.

### 3.5 Not covered by any conversation: 2026-12-06 evening to 2026-12-08 (repo only)

About 150 commits, releases 2.4.37 to 2.4.41 (all tagged 2026-12-07) and the unreleased 2.4.42. Highlights
from `git log`: in-app updates and "What's new" (`856c068`), data folder moved to `%APPDATA%\vizor`
(`528e7bb`), code signing prepared (`e0ee1ac`, `docs/CODE-SIGNING.md`), per-game profiles, OBS integration,
quick panel, noise suppression (RNNoise, DeepFilterNet), push to talk, Game EQ, NVIDIA per-game settings,
then on 12-08 stutter driver finder, headphone EQ, per-app output device, "Vizor 2.4.42" (`c0e2c88`).
`CHANGELOG.md` is the readable summary. How these were verified is UNVERIFIED.

### 3.6 Today's session, 2026-12-13 (reconstructed from the repo only; no conversation text exists)

All commits are by the owner's git identity with a `Co-Authored-By: Claude Opus 5.5` trailer. Feature
branches were built in sibling worktrees (`C:\Claude code free\vizor-wt-n-pivottools`, `vizor-wt-o-layout`,
`-o-psound`, `-o-pplay`, `-o-pdisplay`, `-o-phealth`) and merged into `vizor-merge`.

| Time | Commit | What |
| --- | --- | --- |
| 09:25 | `b4964a6` | README credits contributors aligorgu10 and herakx51 |
| 09:45 | `49ed49e` | Winter, Christmas, Ice themes and snow in the window (merge `0554b45` "pivotlook") |
| 09:50 | `dd19994` | Mic notice: a silent mic says so instead of blaming audio plugins |
| 09:55 | `13b8f0b` | Dashboard readiness card can be hidden; bypass auto start for Roblox (on) and Discord (off) |
| 10:03 | `311d3c4` | Game boost: push-to-start button, redesigned page, auto boost (off by default) |
| 10:10 | `23f049d` | Settings backup never includes `bypass-auto.json` (per-PC Zapret data) |
| 10:38 | `c9baf72` | "Pivot tools": resolution keep-or-revert in 15 s, stretched presets, eye-protection key, hotkeys paused in VALORANT, This PC card |
| 11:08 | `52a3007` | **Page layout system**; Settings in groups with sub-navigation; Dashboard readiness hero (90 files, +2535/-707) |
| 11:34 | `0b1ae03` | Audio page in the new layout |
| 11:38 | `a3e3d64` | Games, Network, Bypass in the new layout |
| 11:39 | `7e6d1f6` | Screen, Overlay, Crosshair in the new layout |
| 12:07 | `8ff3233` | Doctor, Battery, Tools, Sessions, Library, Gamma light in the new layout |
| 14:08 | `5502957` | **Vizor 2.4.43**: `package.json`, `CHANGELOG.md`, `CHANGELOG.tr.md` only |
| 14:22 | `78c3f4e` | Doctor fix: 11 lines in `src/renderer/src/pages/doctor.css`, plus 63 refreshed screenshots |
| 14:36 | (no commit) | `dist\vizor\Vizor-Setup-2.4.43.exe` built |

- The layout system is documented in `docs/DESIGN.md`, section "Page layout (2.4.43)": parts in
  `src/renderer/src/components/layout.tsx` and `layout.css`, exported from `components/ds.tsx`; rules in
  `src/shared/layout.ts`; tests in `tests/layout.test.ts`; "How to convert a page" is a 7-step list there.
- The Doctor fix came after the version commit, so the session was still correcting the look after
  "2.4.43". Whether more visual fixes were pending when it stopped is UNVERIFIED.
- Nothing from today was pushed or tagged. What was tested, and what the owner approved, is UNVERIFIED.

## 4. Decisions and owner preferences

Release and versioning:

- First decision (2026-11-30): release from `main` after merging, one-off, public, version from a commit
  point system: feature 10, fix 3, docs/tests/lint 1, `BREAKING` 100, merges 0; 1000 points = major,
  100 = minor, 1 = patch. Command: `node scripts/version-points.mjs --write`.
- **Repo now differs:** since 2.4.36 the version goes up by one patch per release, by hand. The script today
  prints `3.7.20` (475 commits, 3720 points) while `package.json` says `2.4.43`. Do not run it with `--write`
  without asking.
- A release commit is named `Vizor X.Y.Z` and changes only `package.json`, `CHANGELOG.md`, `CHANGELOG.tr.md`.
  The changelog entry is shown in the app ("What's new", Settings › Updates), in the app's language.
- Releases are public and hard to undo: ask before pushing, tagging or publishing. In-app version number is
  only raised at release.
- Installer is not code-signed. `docs/CODE-SIGNING.md` recommends Certum Open Source Code Signing; nothing bought.
- Private engine sources never go into this public repo (filter shaders, `ref_frames.npz`, `ses_motor.py`).
- Licence: GPL-3.0 (owner's choice, 2026-12-06).

Working with the owner:

- Never quit or kill the running app. Ask the owner to quit it from the tray, then wait for "build" or
  "closed". Quitting stops mic processing and the bypass, and restores boost changes.
- "Pause" means everything stops, including background agents. No heavy jobs (typecheck, tests, build) while
  the owner is in a game; the machine is the gaming PC.
- Do not press mic Start or play sound while the owner may be in a call.
- For visual choices, show options the owner can look at (HTML preview, screenshots) and ask questions; the
  owner said "ask me as many questions as you want".
- Final screenshots only after name and theme are settled.
- Sub-agents: each works alone on its own branch, does not start helpers of its own, and few run at once
  (nested helpers caused duplicate work and half-converted files on 2026-11-30).

UI wishes:

- Simple first: fewer buttons, "options no one cares" hidden behind More/Advanced. Basic, Advanced, Debug levels.
- Themes neither too dark nor too bright; Warm Stone is the default for new profiles. Logo: Visor V.
- Games page: rows, Boost applies immediately, explain why a button is disabled.
- Turkish for every word, formal address ("siz"). Terms: anti-cheat = hile önleyici, 1% low = %1 low,
  throttling = kısma, lag incident = lag olayı, Run Card = Performans kartı, Safe Run = Güvenli Çalıştır,
  ISP = sağlayıcı, Overlay = Oyun içi gösterge, Dashboard = Genel bakış; "Bypass" stays English.
  Glossary: `docs/I18N.md`.
- New users must be offered the download when a feature needs a missing tool.
- VB-Cable: the owner chose to keep the in-app guided install (see risks).
- NVIDIA refusing a custom resolution at 144 Hz: "keep the current behavior for now" (2026-12-06); a later
  commit `f6f4474` offers choices. Current behaviour UNVERIFIED.

## 5. Open work, in priority order

1. **Decide and do the 2.4.43 release.** 36 commits are unpushed, no tag, installer already built.
   First: `git -C "C:\Claude code free\game-control-center" status -sb`, then (needs network, ask first)
   `gh release list --repo 0xmortuex/vizor --limit 5` and `gh release view v2.4.41 --repo 0xmortuex/vizor`
   to copy the asset set of the last release. Ask the owner before any push.
2. **Look at today's redesign in the real app before releasing.** Open `docs\screenshots\` (refreshed today)
   and `docs\DESIGN.md` line 205; ask the owner whether more page fixes are pending after `78c3f4e`.
3. **Confirm with the owner what was never confirmed:** the overlay language error is gone; the Setup checks
   card and Quick test work in a real game. File to open: `src/renderer/src/components/SetupChecksCard.tsx`.
4. **Real-PC tests never done:** Zapret download and VB-Cable guided install (only tested against fakes),
   Turkish Quick find (Ctrl+K), Turkish Windows setting names such as "Bellek bütünlüğü". Start at
   `docs/I18N.md` and the Bypass page.
5. **Versioning scheme:** ask whether to keep +1 patch per release or return to the point script.
   File: `scripts/version-points.mjs`.
6. **Code signing:** `docs/CODE-SIGNING.md`; command once a certificate exists: `pnpm build:signed`.
7. **Audio leftovers from conversation 2:** mismatch check for "Hear yourself", `[MME]` name matching on real
   hardware. Open `src/shared/mic.ts`. Current state UNVERIFIED.
8. **Housekeeping (ask first, deletes local data):** 54 worktrees, 131 local branches, stale local `main`,
   old builds in `dist\` (`win-unpacked*`, `Game Control Center-Setup-*.exe`). First:
   `git -C "C:\Claude code free\game-control-center" worktree list`. Of the 40 October branches not merged by
   ancestry, 38 have their tip commit subject in `vizor-merge` history; `feat/vex-bridge` and
   `w6-cross-mobile` do not.

## 6. Known problems, failed attempts, risks

Tests that fail when the PC is busy (pass when run alone):

- `tests/tune-frames.test.ts`, `tests/boost-real-dummies.test.ts`, `tests/mic-engine-manager.test.ts`,
  `tests/mic-service.test.ts`, mic engine tests over real pipes (37 to 52 s each with a game open), one
  voice-engine device test. Rerun the file alone or with `--maxWorkers=1`.
- `boost-real-dummies` also failed because the agent shell ran at BelowNormal priority.
- `tests/data-files-together.test.ts` fails when a new data file is not in the backup list (it caught
  `battery.json`). `tests/ipc-validation.test.ts` requires a schema for every IPC channel.

Things that did not work, and why:

- Building while the app runs from the output folder: files are locked. Hence `dist/vizor`, and the
  quit-from-tray rule.
- `git worktree remove` on Windows leaves folders behind (long `node_modules` paths); a folder stays locked
  while an agent shell has it as its working directory.
- Commit message through stdin failed; it was written to a file and passed with `git commit -F`.
- GitHub turns spaces in asset names into dots (`Game.Control.Center-Setup-2.1.94.exe`).
- A fresh worktree may lack the Electron binary; packaging still works because electron-builder has its own cache.
- A simulated hover cannot be screenshotted in a real window (the real mouse cancels it); check by focus.
- A branch that changes line endings produces whole-file conflicts. `src/main/ipc-validation.ts`,
  `src/main/windows.ts` and `src/main/helper/connection.ts` are CRLF; keep them so.

Traps in the code:

- Never decide state by matching UI text; it breaks in Turkish. Fixed cases: mic restart notice, "is already
  running" (now `MicConflictError`), power mode and power plans (now by GUID), ISP route errors (codes like
  `[route:busy]`), Scenes. Still text-dependent: tracert "Unable to resolve", `parseTestSigning` (bcdedit
  "Yes"), and three `friendly.ts` rules whose source messages were left in English on purpose.
- Change-journal targets and before/after values must stay English: undo matches on them.
- Only the main window may call IPC; other windows must be sent their data.
- The helper's safe-mode status text is set once; switching language mid-run leaves it in the old language.
- After the data-folder move, a helper task registered earlier still points at the old folder until
  Settings › Admin helper › Set up admin helper is run once (README, "Upgrading from Game Control Center").
- Engine staging fails on purpose when an engine exe does not match its pinned SHA-256
  (`KNOWN_ENGINE_SHA256` in `src/main/mic/discovery.ts`).

Risks:

- VB-Cable's readme says it may not be integrated "in another software installation procedure without Author
  agreement". The in-app install was kept by the owner's choice.
- Zapret/WinDivert are often flagged by antivirus.
- Unsigned installer: SmartScreen warning; the updater can only check the SHA-512 from `latest.yml`.
- Releasing from the wrong ref: local `main` is 183 commits behind.
- No CI (`.github` does not exist); every check is local.

Secrets: none are written here and none appeared in the conversations. GitHub access is the `gh` CLI's stored
login. Signing is driven by environment variables described in `docs/CODE-SIGNING.md`; nothing is committed.

## 7. Run, build, test, release (as actually done)

All from the repo root in PowerShell; quote the path: `cd "C:\Claude code free\game-control-center"`.

| Purpose | Command | Notes |
| --- | --- | --- |
| Install | `pnpm install` | in a new worktree: `pnpm install --frozen-lockfile` |
| Run in development | `pnpm dev` | |
| Type check | `pnpm typecheck` | the build does not type-check; run this first |
| Lint | `pnpm lint` | zero warnings allowed |
| Tests | `pnpm test` | about 5 minutes; 280 test files today |
| Some tests | `pnpm vitest run tests/<name>.test.ts --maxWorkers=1` | used for flaky and area tests |
| Bundles only | `pnpm build:app` | output in `out/` |
| Installer | `pnpm build` | 4 to 5 minutes; output `dist\vizor\Vizor-Setup-<version>.exe`; uploads nothing (`--publish never`) |
| Screenshots | `pnpm screenshots` | safe mode, temporary data, own instance only |
| Theme contrast | `pnpm contrast` | |

- Safe mode: `VIZOR_SAFE_MODE=1` replaces every system change with a log line; `VIZOR_DATA_DIR` picks a data
  folder. The conversations used `GCC_*` names; those are no longer read.
- `pnpm build` first stages the three engines into `engine-bundle/` (git-ignored). The mic engine comes from
  `%USERPROFILE%\mic-boost\dist\micboost-engine.exe` unless `MICBOOST_ENGINE` is set; see `scripts/stage-*.mjs`.
- Conversation 2 built into `dist\win-unpacked` and got `Game Control Center-Setup-0.1.0.exe`; the repo now
  builds `Vizor-Setup-<version>.exe` into `dist\vizor`.

Release, as done on 2026-11-30 and 2026-12-01 (conversation 3):

1. Clean worktree of the release branch, `pnpm install`, typecheck, lint, full tests (rerun flaky files alone).
2. Set the version, `pnpm build`, check the installer contains the mic engine and koffi's `win32-x64` module.
3. Commit, push, check the repo is public, `gh release create v<version>` with the installer and notes that
   include the installer's SHA-256.

Release since the rename (from the repo; the exact commands are UNVERIFIED because those sessions are not in
the source): changelog entries in both languages, a `Vizor X.Y.Z` commit, `pnpm build`, a `.sha256` file beside
the installer, `origin/main` and `origin/vizor-merge` moved to the release commit, tag `vX.Y.Z`, GitHub release
on `0xmortuex/vizor`. The in-app updater (2.4.37 and newer) reads that repo's releases, so the assets of
`v2.4.41` are the model to copy.
