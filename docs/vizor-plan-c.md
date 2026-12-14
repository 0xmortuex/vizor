# Plan: option C, "Settings app + live bar"

This is a plan only: no code. The direction it implements is option C in `docs/vizor-directions-v4.html` (choose C in its picker).

---

## Owner summary (read this first)

**What C changes:**
- A **live bar** sits above every page. It shows the game, FPS, microphone, bypass and the last Doctor result. A setting can make it compact or hide it.
- Rows get **tinted icons**, and some settings get **richer controls**: sliders, preset cards, a mic meter, a stretch preview and a readiness ring.
- Rare options move into a **"More options (n)" fold** at the end of a section.
- Each game gets **its own page** with a breadcrumb.
- The sidebar, the page layout from 2.4.43, the Basic/Advanced/Debug levels, Warm Stone and the V logo all stay.

**Decided on 2026-12-13:**
1. The fold is called "More options (n)".
2. Each game gets its own page with a breadcrumb.
3. The FPS chip is hidden while the overlay is off.

**Remaining risks:**
1. The mic meter could cost CPU in-game. Settled without the full test: the meter pauses while a game runs (section 2).
2. The game page changes how Games works, and its search entries have to move.
3. Turkish chip text has to fit at 980 px.
4. The total is now 88–112 h, up from 62–79 h in the first plan and 40–50 h in v4.

**Where you can stop:**
- You can stop after any step and still have a working app. Section 8 shows what it looks like at each stop.
- Three good points to stop:
  - **After step T:** you only learn whether the meter is cheap enough.
  - **After step 1:** the live bar is on every page.
  - **After step 5:** the four main pages are done.

| Step | What | Hours |
| --- | --- | --- |
| T | Live-bar test on a throwaway branch | 6–8 |
| 0 | Shared parts | 7–9 |
| 1 | Sidebar + live bar + main-process fixes | 13–16 |
| 2 | Home | 6–8 |
| 3 | Game page (Roblox) | 11–14 |
| 4 | Audio, Microphone, Limiter, Voice changer, Voice panel | 11–14 |
| 5 | Doctor | 3–4 |
| 6a / 6b / 6c | The rest, in 3 batches, with your OK after each | 9–11 / 9–11 / 10–13 |
| 7 | DESIGN.md, screenshots, final checks | 3–4 |
| | **Total** | **88–112** |

---

## 1. Fit with DESIGN.md

### Already done by today's layout system

| C needs | Already there |
| --- | --- |
| Sidebar of categories with group headings | The `grouped` nav layout (`Shell.tsx` `GroupedSidebar`, `src/shared/nav.ts`). The rail layout stays as an option |
| Running game in the sidebar | `RunningGameCard` (`Shell.tsx`) and `AppHeader` read `status.runningGames` |
| Dots on nav items for "something is on" | `useActivePages()` (`Shell.tsx:46`) |
| Big readable rows, control in the right-hand column | `Rows` + `SettingRow` (`components/layout.tsx`, `ds.tsx`) |
| Page title, sections, one hero | `Page`, `PageHeader`, `Section`, `PageHero` |
| One short line, the rest behind "More" | `SettingRow desc/more/help`, `More`, `HelpLine`, `splitHelp` (text diet, `tests/layout.test.ts`) |
| Basic / Advanced / Debug | `src/shared/levels.ts`, `useLevel()`, `<Level min>`, the `min` prop on every ds component |
| Search opens folded and hidden things | `search/highlight.ts` opens native `<details>` and hidden `SubNavViews` groups before it scrolls |
| Segmented buttons | `Segmented` (`components/ui.tsx:183`): restyle only |
| Readiness logic | `deriveReadyCheck` (`src/shared/friendly.ts:51`), pure and tested |
| A layout setting | `settings.navLayout` (`schemas.ts:137`, `nav.ts:154`) is the model for the new live-bar setting |

### Needs adding (theme variables only, `min` + `searchId` on everything)

| New part | Where | Built in step |
| --- | --- | --- |
| Tints | `--tint-play/perf/display/sound/health` in `designVars` (`themes.ts`), ≥ 3:1 checked by `tests/design-edges.test.ts` in all 14 themes | 0 |
| Row icon | `SettingRow` gets an optional `icon` (lucide), tinted by the page's nav group | 0 |
| Fold | `Fold` in `layout.tsx`, on native `<details>` like `More`, with a row-count context | 0 |
| Slider | `components/controls.tsx` | 0 |
| Breadcrumbs | optional `crumbs` prop on `PageHeader` | 0 |
| `LiveBar` + its setting | `components/LiveBar.tsx` in `ShellFrame`; `settings.liveBar` | 1 |
| `LevelMeter` | pulled out of `Audio/AudioStrip.tsx` | 1 (first used by the bar) |
| Last Doctor result | main: stored `{at, counts}` + `doctor:last` | 1 |
| Mic subscriber fix | main `MicService` + renderer hook + `mic:snapshot` | 1 |
| `ReadyRing` | `controls.tsx` | 2 (Home) |
| `PresetCards`, `StretchPreview` | `controls.tsx` | 3 (game page) |

### What it can't do as drawn, and why

1. **An FPS number on every page whenever a game runs.** FPS exists only while the overlay is on. `syncFps()` (`controller.ts:~1508`) stops PresentMon when the overlay is hidden, and `pushMetrics` (`app.ts:899`) returns early with no overlay window. **Decided:** the FPS chip is shown only while the overlay is on.
2. **"Games › Roblox" as its own page.** Today a game opens inline as an expanded card. **Decided:** a `games/<id>` sub-view inside the Games page with a breadcrumb. It is not a new `PageId`, so the nav model and its tests stay.
3. **Motion under reduced motion.** The stretch preview, EQ draw-in and meters stay still.

---

## 2. Step T: live-bar test (first, 1 day, throwaway branch)

**Why:** the mic meter sends about 20 messages/s. Whether the bar may run it while you play depends on two facts I can't know from the code.

**Setup:**
- Branch `planc-bar-test` from `vizor-merge`, deleted after the test; nothing merges.
- A bare `LiveBar` with only the mic meter, plus one log line for `document.visibilityState` changes and `BrowserWindow` `hide`/`show` events.
- You have to quit Vizor from the tray for the build and run the game yourself. I never quit the app.

**Pass/fail numbers, fixed before the test:**

| Test | How | Pass | Fail |
| --- | --- | --- | --- |
| **(a) CPU cost of the meter** | One fullscreen game. 3 runs × 5 min with the meter on and 3 × 5 min with it off (mic running in both). Sum the `% Processor Time` of all Vizor processes once a second (PowerShell `Get-Counter`), and read the game's FPS from the overlay | Extra Vizor CPU ≤ **0.5 points** of total CPU (average of the 3 runs), **and** the game's average FPS and 1% low change by ≤ **2 %** | Above either number |
| **(b) "Hidden" under a fullscreen game** | Vizor open and not minimised, then the game in exclusive fullscreen and in borderless fullscreen | `document.visibilityState` turns `hidden` within **2 s** in **both** modes, and the meter stops sending | Not hidden in either mode, or later than 2 s |

**If a test fails, the bar does this instead:**
- **(a) fails:** the bar shows only the mic's on/off state as a static icon, with no meter. The meter stays on the Audio page, where you look at it on purpose.
- **(b) fails but (a) passes:** the meter also pauses while a game runs (`status.runningGames.length > 0`, a typed field) and comes back when the game closes.
- **Both pass:** the plan stays as written.

I write the results into this plan before step 0 starts.

**Interim results, 2026-12-13 (no game yet; test copy on `planc-bar-test`):**

| Case | `document.visibilityState` | Meter | Verdict |
| --- | --- | --- | --- |
| Started hidden in the tray, never shown | `visible` (wrong) | kept running | **Trap:** Electron paints a window created with `show: false` (`paintWhenInitiallyHidden`) |
| Shown, then covered by a borderless full-screen topmost window | `hidden` within 1 s | stopped within 1 s; back within 1 s on uncover | Pass for a borderless cover |
| Minimised | `hidden` within 1 s | stopped | Pass |
| Closed to the tray after being shown | `hidden` | stopped | Pass |

**Rule change from this:** the bar runs the meter only while `visibilityState === 'visible'` **and** main says `isVisible() && !isMinimized()`. Visibility alone is not enough.

**Aim Lab run, 2026-12-13:** each time Vizor came to the front it said `visible` within 1 s, and each time it went behind it said `hidden` within 1 s. Which hidden stretch was exclusive and which was borderless fullscreen was not recorded.

**Step T closed early, 2026-12-13.** The owner chose not to repeat the test. Run (a) never ran, and the mic could not start (see the risks). **Final rule instead of the test:** the bar's meter runs only while **no game is running** (`status.runningGames.length === 0`) **and** `visibilityState === 'visible'` **and** main says `isVisible() && !isMinimized()`. While a game runs, the mic chip shows on/off only. So the in-game cost of the meter is zero by design, and neither (a) nor (b) is needed. The test code is kept in `git stash` ("planc step T bar test (throwaway)").

---

## 3. The live bar

**Layout:**
- One row, 52 px high, between the header and the page, on every page.
- Up to five chips, each a real `<button>` that opens its page. The Doctor chip sits on the right. The FPS chip is hidden while the overlay is off.
- Under 1100 px wide, the chips drop their second line. Under 900 px, the FPS chip folds into the game chip.

**Setting: `settings.liveBar` = `'full' | 'compact' | 'hidden'`** (absent means `'full'`):
- It sits in Settings next to "Navigation layout", built the same way as `navLayout`.
- **Compact:** one 32 px line of icons with a state dot. It has no meter and no FPS line, so it doesn't subscribe to `mic:meters` or `overlay:metrics`.
- **Hidden:** no bar and no subscriptions at all.

**Accessibility (one choice):** the bar is a plain labelled region, `<section aria-label="Live status">`, with **no** `role="status"` and **no** `aria-live`.
- An FPS number and a meter that change every second would flood a screen reader.
- Each chip's button carries its full state in its name, e.g. "Microphone: on".
- Screen-reader users reach the bar with Tab like any other control.

**State rule:** every state is read from typed fields (enums, booleans, numbers), never from text.

| Part | Data source in code | Updates / cost while a game runs | Idle state |
| --- | --- | --- | --- |
| **Game** | `useApp().status.runningGames[0]` (`RunningGame`, `types.ts:177`), pushed on `status` (`state.tsx:86-99`). Detector: `ProcessWatcher` (`main/processes/watcher.ts`), 2000 ms, matched in `Controller.runningGames()` (`controller.ts:561`) | **Nothing extra.** Already running; the push is debounced to 80 ms and only fires on change | `runningGames.length === 0` → "No game running" (`ui.nav.noGame`), opens Games |
| **FPS line** | `overlay:metrics` push (`OverlayMetrics`, `types.ts:221`), already sent to the main window (`app.ts:961`). Gated on `status.overlay.visible` and `status.overlay.fps` | 1 message/s, **only while the overlay is on**. Last 30 values kept in a ref, with no React state per sample | No game, or overlay off → **chip hidden**, no subscription. Overlay on but `fps.unavailable` or `status.overlay.fps === 'unavailable'` → "FPS unavailable" |
| **Mic meter** | State: `mic:state` push (`MicSnapshot.status`, `mic.ts:315`), `running`, `phase`. Level: `mic:meters` (`MicMeters`, `mic.ts:329`) through the shared subscriber hook (section 4) | ~20/s from the engine; drawn at ~10 frames/s through a CSS variable on a ref. Subscribed only while `running`, the window is visible and the setting is `full`. **Final rule set by step T** | `running === false` → static icon + "Microphone off" (`audio.strip.off`), no subscription. `phase === 'failed'` → warning tone, opens Audio |
| **Bypass** | `useApp().status.bypass` (`BypassStatus`, `types.ts:140`), `state` enum + `profileId` → name from `data.bypassProfiles` | **Nothing extra.** Comes with the same `status` push | `stopped` → "Off". `error` → danger tone, opens Bypass |
| **Doctor** | **None yet.** `doctor:run` (`main/doctor/handlers.ts:13`, `DoctorService.run()` `service.ts:144`) returns a `DoctorReport` but keeps nothing. **Add:** main saves `{at, counts}` after every run (a small JSON in the data dir), with `doctor:last` as both an invoke and a push | **Nothing while playing.** The bar never runs the Doctor | No saved result → "Doctor not run yet", opens Doctor. `counts.fail > 0` → danger; `warn > 0` → warning; else ok (existing `doctor.page.*` plurals) |

**Optional, in step 1:** `ReadyCard` reads `doctor:last` instead of re-running the whole Doctor every time Home opens.

**Turkish fit check:** the screenshot script (step 1 onward) fails if any chip's text is cut off or overflows. It checks each chip's `scrollWidth` against its `clientWidth`, in TR and EN, at 980×640 and 1100×700, in both `full` and `compact`.

---

## 4. Mic subscriber fix (step 1)

**The bug today:**
- `mic:subscribe` sets a single flag (`MicService.subscribed`, `main/mic/service.ts:108,221`).
- `Wizard.tsx:542` calls `invoke('mic:subscribe', false)` only to *read* the snapshot, with no matching `true`. Opening that wizard step turns meters off for the Microphone page (`Microphone.tsx:223`).
- With a live bar, any page that unsubscribes would also silence the bar.

**The fix:**
1. **A read call for the Wizard.** Add a new invoke `mic:snapshot` (no arguments, returns `MicSnapshot`, validated in `ipc-validation.ts`). `Wizard.tsx:542` uses it, so it no longer touches the subscription.
2. **Count in the renderer.** A shared hook, `useMicMeters()`, keeps one count for all users in the window: the bar, the Microphone page and the Audio strip. It sends `mic:subscribe(true)` when the count goes 0 → 1 and `false` when it goes 1 → 0. No component calls `mic:subscribe` directly any more.
3. **Track per window in main.** `MicService` keeps a set of subscribed `webContents` ids instead of one boolean. Meters are sent while the set isn't empty. An id is removed on `mic:subscribe(false)`, and also when that window is `destroyed`, `render-process-gone` fires, or it reloads (`did-start-navigation` on the main frame). So a closed, crashed or reloaded window can't leave a stale "on".
   - Today only the main window is a trusted sender (`ipc.ts:18-19`), so in practice this protects against reload and crash.
4. **Unit tests:** `tests/mic-subscribers.test.ts`:
   - two subscribers, one leaves → meters keep flowing;
   - a window is destroyed while subscribed → meters stop;
   - `mic:snapshot` leaves the set unchanged;
   - the renderer hook sends exactly one `true` and one `false` for nested mounts.

---

## 5. The fold: "More options (n)"

**How it works:**
- `Fold` is a native `<details>`, so `search/highlight.ts` already opens it when a search hit is inside.
- **The count is real.** Each `SettingRow` inside a `Fold` registers through a React context when it mounts. The count is the number of rows actually rendered at the current level, never read from text and never hard-coded.
- A fold with 0 rows at the current level is not drawn.
- The open/closed state is remembered per page for the session, like `search/tabs.ts` keeps the chosen sub-view.

**Rules, so it never hides what people need:**
1. A row goes into a fold only if the page's common job doesn't need it. Basic still fits on one screen for that job, without opening anything (DESIGN.md).
2. **A row with a problem comes out.** A row in a warning or danger state (its `tone` goes through the same context) opens the fold by itself and puts a warning chip on the label.
3. Main actions (Play, Start/Stop, Fix) are never folded.
4. At most one fold per section, always at its end.

**How it relates to the levels (all three stay):**

| Level | What the fold holds |
| --- | --- |
| **Basic** | Rare Basic-level options. Advanced-level rows are **not** in it; they stay hidden as today, and search still finds them with a level tag |
| **Advanced** | The same fold plus that section's Advanced-level rows. The count goes up, e.g. (2) → (5) |
| **Debug** | Unchanged: Debug parts stay in their own `min="debug"` sections, never inside a fold |

The fold changes **where** an option sits. The level still decides **whether** it exists.

---

## 6. Rich controls

Each one wraps settings that already exist. It keeps the same number of actions and adds no new buttons.

| Control | Built in step | Replaces / wraps | Action count |
| --- | --- | --- | --- |
| **Slider** | 0 | All 24 bare `<input type="range">` in 16 files (`Microphone.tsx`, `Audio/VoiceFxNoise.tsx`, `Audio/MixerTab.tsx`, `Overlay.tsx`, `Gamma.tsx`, `ScreenColor.tsx`, `crosshair/Controls.tsx`, `Sounds/*`, …), all swapped at once so every page matches | Same: one value, same IPC |
| **Segmented** (restyle) | 0 | Existing `Segmented` (`ui.tsx:183`), CSS only, so every page changes together | Same |
| **LevelMeter** | 1 | The meter in `Audio/AudioStrip.tsx`, shared with the bar | Display only |
| **ReadyRing** | 2 | `deriveReadyCheck` output on Home (`ReadySetup.tsx:73`), existing fix buttons below it | Same buttons |
| **PresetCards** | 3 | Boost preset (`boost2:setConfig {preset}`, `safe / competitive / everything`, `Boost2.tsx:73`; "everything" only at Advanced) and picture preset. **Not** the mic presets: six choices stay a segmented control | Same: one click = the same call |
| **StretchPreview** | 3 | Beside the resolution picker in `GameProfilePanel.tsx:127` (`r.stretched`). Not interactive | Same: the picker is the only control |

---

## 7. Steps

**Every step:**
- Work happens on its own branch and merges into `vizor-merge` after your OK.
- Each page is one commit, with before/after screenshots.
- I ask before tests or builds, I never quit the app, and nothing is pushed.

**Checks on every step:**
- Tests: `tests/i18n.test.ts`, `tests/layout.test.ts`, `tests/search.test.ts`, `tests/nav-model.test.ts`.
- Screenshots: a new `scripts/planc-screenshots.mjs` (on the pattern of `layout-screenshots.mjs`), in safe mode with temp data, after `pnpm build:app`. The output goes to `out/`, not the running app in `dist`.
- Screenshot set: **EN and TR**, Warm Stone, one light theme, HUD Large, 980×640, plus the chip-fit check from section 3.

| # | Step | Pages / files | Hours | Extra check |
| --- | --- | --- | --- | --- |
| T | Live-bar test (section 2) | throwaway branch | 6–8 | Results written into this plan |
| 0 | Shared parts only: tints, row icon, `Fold` + count context, `Slider` (all 24 swapped), `Segmented` restyle, `PageHeader crumbs` | `themes.ts`, `layout.tsx/.css`, `ds.tsx`, new `controls.tsx`, the 16 slider files | 7–9 | Fold count per level unit test; tint contrast in all 14 themes |
| 1 | Sidebar restyle (tinted group icons, Doctor badge), **live bar** + `LevelMeter` + `settings.liveBar`, Doctor last result, mic subscriber fix | `Shell.tsx`, `shell.css`, new `LiveBar.tsx`, `Settings.tsx`, `schemas.ts`, `main/doctor/*`, `main/mic/service.ts`, `app.ts`, `shared/ipc.ts`, `ipc-validation.ts`, `Wizard.tsx`, `Microphone.tsx`, `AudioStrip.tsx` | 13–16 | Doctor store test; `mic-subscribers.test.ts`; every idle state on screen; chip-fit check |
| 2 | Home: `ReadyRing` + fixes, Your games rows, fold | `Dashboard.tsx`, `ReadySetup.tsx`, `controls.tsx` | 6–8 | `friendly-*` tests still pass |
| 3 | Game page: `games/<id>` sub-view with breadcrumb; `PresetCards`, `StretchPreview`, "Start for Roblox", fold. **Move Games' search entries** (`searchId="games.profiles"` in `Games.tsx:288` and the per-game entries in `search/entries-f-profiles.ts`, `entries-launch.ts`, `entries-nvprofile.ts`, `entries-profaudio.ts`, `entries-corepark.ts`, `entries-footeq.ts`, `entries-obs.ts`) to the new game page | `Games.tsx`, `pplay/*`, `GameProfilePanel.tsx`, `controls.tsx`, `search/*` | 11–14 | **New test** in `tests/search.test.ts`: a hit on a per-game setting opens `games/<id>` for the right game and scrolls to the row; a hit with no game picked opens the Games list |
| 4 | Audio: tabs become `SubNavViews`; Microphone devices row with meter, noise suppression, EQ, fold; **LimiterCard**, **VoiceFx** (+ `VoiceFxNoise`, `VoiceFxPresets`), **VoicePanel** | `pages/Audio/*`, `Microphone.tsx`, `components/VoicePanel.tsx` | 11–14 | `audioTab` search entries still open the right group |
| 5 | Doctor: header counts, findings with "What to do", fix buttons, disabled fix with its reason | `Doctor.tsx` | 3–4 | |
| 6a | Play & performance: Bypass (2 h), **Game boost: old `PageHead` conversion** (`Boost.tsx`, 3 h), Overlay (2 h), Crosshair (2 h) | 4 pages | 9–11 | **Your OK before 6b** |
| 6b | Display & sound: Screen (2 h), Gamma light (1.5 h), Network (2 h), **Sounds** (`pages/Sounds/*`, 6 files, ~1,700 lines, 4–5 h) | 4 pages | 9–11 | **Your OK before 6c** |
| 6c | System: Settings (2 h), Battery (1.5 h), Tools (2 h), Sessions (1.5 h), Library (1.5 h), **LibraryDetail: old `PageHead` conversion** (3 h) | 6 pages | 10–13 | **Your OK before 7** |
| 7 | DESIGN.md update (live bar, Fold, controls, tints, live-bar setting), full screenshot refresh, final typecheck / lint / test / contrast **with your OK** | docs, scripts | 3–4 | `pnpm contrast` |
| | **Total** | | **88–112 h** | |

**Why the total went up from 62–79 h:**
- the test day: +6–8 h;
- the mic fix with per-window tracking and its tests: +2 h;
- the live-bar setting and the fit check: +1–2 h;
- moving the search entries and their test: +3 h;
- the four missing Audio/Sounds parts: +7–9 h;
- the two old-`PageHead` conversions counted as conversions: +3 h;
- step 6 re-estimated page by page instead of a flat 1.5–2 h each: +4–6 h.

Moving ReadyRing, PresetCards and StretchPreview out of step 0 changes *when* they're built, not the total.

---

## 8. If work stops after a step

Every step ends with the tests passing and the screenshots taken, so every stop is a working app. Pages that aren't converted yet keep the 2.4.43 layout, with the same header, sidebar, spacing, rows and theme. The difference between a converted page and an old one is tint icons, folds and rich controls, not a different layout.

| Stop after | What the app looks like | Works? Consistent? |
| --- | --- | --- |
| T | Exactly 2.4.43. The test branch is deleted | Yes / yes |
| 0 | 2.4.43, but every slider and segmented control has the new look, all at once. Nothing uses the fold or icons yet | Yes / yes: the restyles apply everywhere together |
| 1 | The live bar above every page, the sidebar with tinted group icons, and the setting to hide the bar. Every page below it is still 2.4.43 | Yes / yes: the bar is the same on every page |
| 2–5 | Home, the game page, Audio and Doctor have icons, folds and rich controls; the other pages are plain 2.4.43 rows under the same bar | Yes / mostly: icons and folds appear only on converted pages. Boost and LibraryDetail still use the old `PageHead`, as they do today |
| 6a / 6b / 6c | Each batch removes a group of old-style pages. After 6c, no old `PageHead` is left | Yes / one more group matches after each |
| 7 | Done; DESIGN.md describes all of it | Yes / yes |

One mixed case to know about: after step 3, a game's settings live on its own page, while Game boost (until 6a) still opens the old way. Both work; they just look different.

---

## 9. New words

These are all the new English strings, each with formal Turkish ("siz"), per the `docs/I18N.md` glossary. Everything else reuses existing keys.

| Key (proposed) | English | Turkish |
| --- | --- | --- |
| `ui.live.label` | Live status | Canlı durum |
| `ui.live.game` | Current game: {game} | Şu anki oyun: {game} |
| `ui.live.fpsUnavailable` | FPS unavailable | FPS okunamıyor |
| `ui.live.micLevel` | Microphone level | Mikrofon seviyesi |
| `ui.live.doctorNever` | Doctor not run yet | Doktor henüz çalıştırılmadı |
| `ui.live.doctorAt` | Last check-up: {time} | Son denetim: {time} |
| `ui.live.setting` | Live status bar | Canlı durum çubuğu |
| `ui.live.settingDesc` | Shows the game, FPS, microphone, bypass and Doctor above every page. | Her sayfanın üstünde oyunu, FPS'i, mikrofonu, Bypass'ı ve Doktor'u gösterir. |
| `ui.live.full` | Full | Tam |
| `ui.live.compact` | Compact | Kompakt |
| `ui.live.hidden` | Hidden | Gizli |
| `layout.fold.more` | More options ({count}) | Diğer seçenekler ({count}) |
| `layout.fold.needsLook` | Something here needs a look | Buradaki bir seçeneğe bakmanız gerekiyor |
| `layout.crumbs.label` | You are here | Bulunduğunuz yer |
| `dashboard.ready.toFix` (plural) | one: 1 thing to fix · other: {count} things to fix | one: Düzeltilecek 1 şey · other: Düzeltilecek {count} şey |
| `dashboard.ready.ringLabel` | {passed} of {total} checks passed | {total} denetimden {passed} tanesi geçti |
| `profiles.ui.stretchPreview` | Preview: {size} stretched to fill your screen | Önizleme: {size}, ekranınızı dolduracak şekilde gerilmiş |

These existing Turkish strings break the glossary, so I'll fix them on the page where they show (no new keys):
- `games.rows.preset` and `footeq.preset` use "ön ayar" / "Ön ayar". The glossary says **hazır ayar**.
- `games.rows.crosshair` uses "Nişangâh". The glossary says **Nişangah**.
- `games.rows.overlay` uses "FPS katmanı". The glossary says **Oyun içi gösterge**.

---

## 10. Decisions and risks (most serious first)

**Decided on 2026-12-13:**
- Fold label: "More options (n)".
- Each game gets its own page with a breadcrumb (`games/<id>` sub-view).
- The FPS chip is hidden when the overlay is off.

**Remaining risks:**
1. **The mic failed to start after Vizor was force-closed during step T** ("Windows refused to open the microphone … together with CABLE Input"). Restarting Windows audio did not fix it; it worked again later the same day in the installed Vizor. Lessons for step 1: never end Vizor while its mic engine streams, and run test copies in safe mode with temp data, because an unpackaged run with real data shows Windows notifications and Electron then adds an `Electron.lnk` that hides Vizor in Start.
2. **The game page changes how Games works.** Today a game opens as an inline card. Its search entries move in step 3, guarded by a new test.
3. **Turkish text in the bar.** Turkish runs about 30 % longer. The chip-fit check catches overflow, but the fix may be shorter Turkish words or dropping the second line earlier.
4. **No FPS in the bar without the overlay.** This was chosen on purpose: starting PresentMon just for the bar would cost CPU in-game and needs the admin helper.
5. **Size.** 88–112 h is about twice v4's 40–50 h. The three batches in step 6 and the stop table in section 8 let you end early with a consistent app.
