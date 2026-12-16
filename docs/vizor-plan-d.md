# Vizor plan D: four features and two chores (decided 2026-12-16)

Mockups: [features-mockups.html](features-mockups.html). Picks below are the owner's. Every new word needs Turkish
(formal "siz", glossary in docs/I18N.md); follow docs/DESIGN.md (Page layout, Fold, SettingRow, levels).

## Chores
1. **Release script** — done: `scripts/release.ps1` (README Development table). Not yet run or committed.
2. **Flaky tests** — make these pass under full-suite load, not only alone: mic-input-watch, tools-cleaner-run,
   tune-frames, boost-real-dummies, blackbox-concurrency, voicefx-real, mic-engine-manager. Fix the timing cause
   (fake timers, awaited events), never by raising timeouts or retries.

## Features (one branch each)
1. **Mouse and controller check — Mouse A: in the Doctor.** New Doctor side-list view "Mouse & controller".
   - Mouse: renderer `pointerrawupdate` + `getCoalescedEvents()` timestamps while the person moves the mouse for a
     fixed 5 s after one click ("Test my mouse"). Report Hz and steadiness (jitter). No main-process raw input.
   - Keep the last result (main side, own small file or data.json) and add a Doctor check from it via a new optional
     `DoctorReaders` reader (doctor/service.ts, pattern of micdoc/devwatch): warn when below 500 Hz; "not tested yet"
     is not a warning.
   - Controllers: connected XInput pads only (quickpanel/pad-xinput.ts). Say plainly that a controller's rate can't
     be measured through XInput.
2. **Shader cache cleanup — Tools › Cleaner.** Already has shader-d3d, shader-nvidia (DXCache, GLCache), shader-amd.
   Add: NVIDIA `%LOCALAPPDATA%Low\NVIDIA\PerDriverVersion\DXCache`, Steam `steamapps\shadercache`, and
   `C:\ProgramData\NVIDIA Corporation\NV_Cache` (admin, through the helper with the same allow-list re-check).
   Owner: "let the user know, strict, no skip": shader categories get a warning the person must acknowledge every
   time (a checkbox "I understand games rebuild these and may stutter at first", no "don't ask again"), and the
   NV_Cache one says it needs the admin helper.
3. **Share a game's setup — Share A: top of the game page.** "Share" next to Play/Boost on Games › game;
   "Import a setup" next to "Add game" on the Games list. Code `VIZOR-GS1-` = base64url(deflate(envelope)+CRC),
   mirroring main/runcard/codec.ts (reuse crc16/base64url/deflate, `looksPrivate`). Include preset, tweaks, overlay,
   gamma, resolution, filter; exclude exePath, device ids, bypassProfileId, mic, closeApps names. Import: strict zod,
   tweakIdSchema/exeNameSchema, boost2 allow-lists, then a preview; nothing applies until confirmed.
4. **Weekly recap — Week A: Dashboard card.** Shows from Monday under the readiness ring with "Got it"; last week's
   play time, average FPS and stutter vs the week before, and what Vizor fixed. Pure builder in
   shared/weekly-recap.ts from sessions + recap.json; remember the last shown week start; one toast through the
   notice prefs (new NoticeAbout kind, en/tr, tests), deferred while playing. Afterwards it stays in Sessions.
