# Vizor

A Windows app for your gaming PC that puts game boost, FPS overlay, screen and sound tools, network checks and PC health in one place, and always puts back what it changed.

<!-- TODO(redesign): retake the hero screenshot on the redesigned Dashboard. -->
![Vizor dashboard](docs/screenshots/readme-hero.png)

> **About the name.** The app is being renamed from *Game Control Center* to *Vizor*. The code has not been renamed yet, so the installer, the data folder (`%APPDATA%\game-control-center`), the scheduled task and some window titles still say *Game Control Center*.

## What it does

The app is split into five groups.

**Play**
- **Dashboard**: a "Ready to play" check, quick buttons for the things you toggle most, and your last session at a glance.
- **Games**: the list of games Vizor watches, and what happens when each one starts.
- **Library**: ready-made advice for 245 games and launchers, which you can turn into a game profile with one click.

**Performance**
- **Game boost**: closes or pauses background apps, raises the game's priority and switches the power plan while you play, then puts it all back.
- **Network**: live ping, a connection quality check, a DNS switch and benchmark, a Wi-Fi check and a report you can send to your internet provider.
- **Bypass**: runs Zapret so blocked games and Discord work again.

**Display**
- **Screen**: change resolution (including stretched and NVIDIA custom ones), eye protection, and a picture filter like NVIDIA's game filter.
- **Overlay**: FPS (with 1% and 0.1% lows), ping, CPU and GPU load and temperatures over your game.
- **Crosshair**: design your own crosshair and show it over any game.
- **Gamma light**: brighten dark games with a hotkey.

**Sound**
- **Audio**: a cleaner, louder microphone, a soundboard, a voice changer, text-to-speech and per-app volume rules.

**Devices & health**
- **Battery**: battery levels of wireless headsets and mice, also on the taskbar.
- **Doctor**: checks your setup and hardware health, backs up your settings and lists every change Vizor made so you can undo it.
- **Tools**: disk cleaner, space viewer, memory, startup apps and Safe Run for files you do not trust.
- **Sessions**: your play history with FPS, what slowed a game down and what changed since last time.

## Getting started

### Requirements

- **Windows 10 or 11, 64-bit.** Vizor is developed and tested on Windows 11.
- **Admin helper (one UAC prompt, once).** Vizor runs without admin rights. A few things need them, so you set up a small helper once and Windows asks you one time. See [The admin helper](#the-admin-helper).
- **VB-Audio Virtual Cable (optional).** Needed for the microphone, soundboard, voice changer and text-to-speech to reach Discord or a game. Vizor can download and start VB-Audio's installer for you.
- **Zapret (optional).** Only for the Bypass page. Vizor can download a pinned, checked release for you.
- **LibreHardwareMonitor (optional).** Windows does not give apps the CPU temperature. If LibreHardwareMonitor runs as administrator, Vizor reads temperatures from it.
- **Ollama (optional).** Only for the "Explain this" AI coach and the storage chat. Runs on your own PC.

### Install

Run `Game Control Center-Setup-<version>.exe`. It installs for all users in Program Files, so Windows asks for admin rights once during the install. This matters for safety: the admin helper points at the installed app, and normal programs cannot replace files there.

<!-- TODO(redesign): installer file name changes when the code is renamed to Vizor. -->

### The setup wizard

The first time Vizor starts, a short wizard walks you through it, one question per screen. Every step can be skipped and finished later.

1. Language
2. Look (theme)
3. Detail level (Basic or Advanced)
4. Requirements: sets up the admin helper and offers to install what is missing
5. Your games
6. Start with Windows

<!-- TODO(redesign): confirm the final wizard steps, their labels and what the requirements step installs; add screenshot docs/screenshots/readme-wizard.png. -->
![Setup wizard](docs/screenshots/readme-wizard.png)

Existing installs do not get the wizard by surprise: they see a one-time banner instead.

### How the app is organised

- **Detail levels.** *Basic* shows the pages most players need. *Advanced* also shows Library, Network, Gamma light, Tools and Sessions, and more options on each page. *Debug* adds technical details. Nothing is removed in Basic: every page is still reachable from the search.
- **Sidebar.** Pages sit under the five groups above. If you prefer, switch to a narrow icon rail with a panel for the current group. Settings is at the bottom of both.
- **Search.** The search bar at the top (**Ctrl+K**) finds pages, features, single settings and your games, and jumps straight to the setting.
- **Look.** Dark and Light themes plus 12 more (NVIDIA, Midnight blue, Purple, Crimson, Sunset, OLED black, Turquoise, Pink, Gold, Light green, Light blue, Lavender), a choice of Windows fonts, four text sizes and two styles: *Soft* (rounded, Windows 11 style) or *HUD* (cut corners, narrow capital headings).

<!-- TODO(redesign): where the detail level switch, the layout choice and the look settings live (sidebar footer / Settings), with exact labels. -->

## Features

### Games and the Library

Add a game, and Vizor notices when its program starts (checked every 2 seconds). Per game you can choose a boost, a bypass profile, a gamma preset, a crosshair, a scene, a refresh rate and more. Nothing is applied without asking unless you turn on "Apply without asking" for that game, and that option only unlocks after you have seen a preview.

The **Library** has an entry for 245 games and launchers plus 8 general ones (shooter, MMO and so on): the anti-cheat, apps worth closing, power and Windows advice, ping hosts and in-game tips, with sources and dates. Every entry is rated Medium or Low confidence, and it says so. Program names that are not verified, or that several games share (like `launcher.exe`), are never trusted on their own: you confirm the game's real program first.

Installed games are found read-only from Steam, Epic, Riot, Battle.net, the EA app, Ubisoft Connect, Roblox and Minecraft. Vizor never opens logins, tokens or account files.

<!-- TODO(redesign): screenshot docs/screenshots/readme-library.png -->
![Library](docs/screenshots/readme-library.png)

### Game boost

Per game: apps to close or pause, high priority, a power plan, and whether closed apps start again afterwards. You always see a preview of the exact apps and changes first. Windows core processes, `explorer.exe`, security software, anti-cheat and the game itself are never touched. When the game exits, everything goes back. If the app crashes, the next start puts it back.

In **Advanced**, the advanced boost adds safe, reversible tweaks (processor minimum state, Game Mode, Game Bar capture off, efficiency mode for background apps and more). Each one has an honest evidence label: *proven*, *situational* or *mostly placebo*. **Compare** measures your FPS with the boost off and on and only says it helped when the numbers show it. **Auto-tune** (off by default) can test one tweak at a time over several play sessions and keep only what measurably helps.

<!-- TODO(redesign): screenshot docs/screenshots/readme-boost.png -->
![Game boost](docs/screenshots/readme-boost.png)

### Network

- **Live ping** to Cloudflare, Google, Discord, Roblox or your own targets, with jitter and packet loss.
- **Quality monitor**: min, average, max, 95th percentile and a plain verdict like *Good for games* or *Spiky*. Add your own game server.
- **DNS**: see each adapter's DNS, switch to Cloudflare, Google or Quad9 with one click, and **Restore original DNS** any time. A benchmark measures which DNS server is fastest from your PC without changing anything.
- **Wi-Fi**: signal, channel and whether your lag spikes line up with Wi-Fi drops.
- **ISP report**: keeps a log of bad minutes and runs a route check, then writes a report you can send your provider. It masks your user name, computer name and paths.

Pinging only runs while you are looking at it, or while a game runs if you turn that on.

<!-- TODO(redesign): screenshot docs/screenshots/readme-network.png -->
![Network](docs/screenshots/readme-network.png)

### Bypass (Zapret)

Starts and stops Zapret `winws` profiles (Roblox, Discord, or your own), on its own when a game starts if you want. Vizor keeps its own checked copy of Zapret: import it from a folder (you see every file and its SHA-256 before anything is copied) or let Vizor download a pinned release. You can edit hostlists with undo, start the bypass at sign-in, and see other tools that already start Zapret on your PC (Vizor lists them but never deletes them). Starting winws needs the admin helper.

Antivirus programs often flag WinDivert and `winws.exe` as "HackTool" or "RiskWare". If files vanish after unpacking, the page tells you how to restore them in Windows Security.

### Screen

- **Resolution.** Pick from a list of resolutions, star your favourites and **Go back** to the previous one. A size narrower than your screen is stretched to fill it. A size Windows does not list can be added as an NVIDIA custom resolution (NVIDIA cards only). In Games, each game can also get its own refresh rate, which is put back when it exits.
- **Eye protection.** Makes the screen warmer and slightly dimmer (Light, Medium, Strong or a slider). Uses the Windows screen colour filter, so it works over full-screen games and leaves NVIDIA settings alone.
- **Picture filter.** Five ready-made looks (Normal, Vivid, Brighten darks, Clear view, Cinematic), every slider of NVIDIA's game filter, saved profiles, a before/after preview and an on/off hotkey (**Ctrl+Shift+F**). Two modes:
  - *Performance*: uses the Windows colour filter. No added lag, no screen capture. Sharpen and clarity are not available.
  - *Full NVIDIA*: copies the whole screen, filters it on the graphics card and draws it over the screen. Adds about one frame of latency and does not work in exclusive fullscreen. See the [anti-cheat note](#privacy-safety-and-honesty).

The screen colour is set back to normal when the app quits or crashes.

<!-- TODO(redesign): screenshot docs/screenshots/readme-screen.png -->
![Screen](docs/screenshots/readme-screen.png)

### Overlay, crosshair and gamma light

- **Overlay** (**Ctrl+Shift+O**): a click-through window on top of your game that never takes focus. FPS with 1% and 0.1% lows (from PresentMon, shipped with the app; needs the admin helper), ping, CPU and GPU load, temperatures and a clock. When a value is missing it says why. **Test FPS capture** tells you exactly which step fails. In Advanced you also get a frame-time graph and a throttling card that explains why clocks drop (heat, power limit, battery).
- **Crosshair** (**Ctrl+Shift+X**): many styles, 30 stock crosshairs, your own library, share codes, one per game. It is a separate window; nothing is injected. It can show the matching Counter-Strike 2 console commands and import a VALORANT crosshair code (approximate).
- **Gamma light** (**Ctrl+Shift+G**): Off, Light, Strong or your own curve. Your original gamma is saved first and always comes back: on Off, on quit, after a crash and at the next start.

Exclusive-fullscreen games hide every overlay window. Use borderless or windowed fullscreen.

<!-- TODO(redesign): screenshot docs/screenshots/readme-overlay.png -->
![Overlay](docs/screenshots/readme-overlay.png)

### Audio

One page with tabs for your microphone and everything you send through it. Your voice and sounds go into the VB-Audio Virtual Cable; in Discord or your game, pick **CABLE Output (VB-Audio Virtual Cable)** as the microphone.

- **Microphone**: presets (Natural, Clear, Loud, Broadcast, Max), noise gate, steady volume, **Test my mic** with a plain verdict, and a preset per game. If a USB or wireless headset dongle drops and the microphone goes silent, the engine restarts once by itself with a fresh device list and tells you.
- **Soundboard**: your own sound files with hotkeys, categories, favourites, trimming and per-sound routing (both, headphones only, or the call only). Can lower your mic while a sound plays. Can also control Soundpad if you use it.
- **App volumes**: a volume slider per app, and rules like "when this game runs: Discord 60%, music 30%". Your earlier volumes come back when the game ends.
- **Voice changer and text-to-speech**: crackle and bass effects on your voice, with **Ctrl+Shift+F6** to start and stop. **Speak** reads what you type in a Windows voice, and you can save phrases for one click. The voice changer and the microphone cannot run at the same time, because both write to the cable.

Vizor never ships, downloads or searches for sound clips. The sounds are your own files.

<!-- TODO(redesign): screenshot docs/screenshots/readme-audio.png and the exact tab names. -->
![Audio](docs/screenshots/readme-audio.png)

### Battery

Battery level, charging state, estimated hours left and a 24-hour or 7-day chart for supported wireless devices: SteelSeries Arctis Nova 5, Wraith W1 / W1 Freestyle, and wireless mice on a Compx receiver (brands such as ATK, VXE and MCHOSE). Levels also show in the tray and, if you turn it on, as a small bar next to the taskbar clock. You get a notice at a low level you pick. It only reads; no setting is ever written to a device.

### Doctor

- **Checks**: admin helper, virtual cable, engines, Zapret files, FPS capture, hotkeys, data files, power plan, Game Mode and free space. Each row says PASS, WARN or FAIL in words and what to do. It never fixes anything by itself.
- **Hardware health**: drive health and wear, hardware errors, unexpected shutdowns, graphics driver resets and laptop battery wear, with a daily trend.
- **Game readiness**: graphics driver age, refresh rate, per-game GPU preference, and drivers or tools some anti-cheats dislike.
- **History (restore points)**: every change Vizor made, with **Undo** for each and **Put my PC back** for all.
- **Backup and restore** of your settings, and a **diagnostics report** with your user name, computer name and paths masked.

<!-- TODO(redesign): screenshot docs/screenshots/readme-doctor.png -->
![Doctor](docs/screenshots/readme-doctor.png)

### Tools

- **Disk cleaner**: temp files, caches, shader caches and browser caches (never cookies, history or logins). Nothing is deleted until you tick it and confirm the exact file count and size.
- **Space viewer**: what fills your drive, as a treemap. Optionally ask questions about it (the storage chat).
- **Memory**: which apps use RAM, with a manual trim. It does not raise FPS, and the page says so.
- **Startup**: switch startup apps on or off, exactly like Task Manager does, with undo.
- **Safe Run**: try a file you do not trust inside Windows Sandbox (Windows Pro, Enterprise or Education) and get a report of what it did. A quiet run does not prove a file is safe.
- Launchers for Wise Disk Cleaner, WizTree and Wise Memory Optimizer if you have them.

### Sessions

Every game session is recorded: how long, what was on, average FPS and lows, and whether everything was put back. On top of that:

- **Why is my game limited?** GPU-bound, CPU-bound, memory, frame cap, throttling, disk or network, with what would and would not help.
- **Lag detective**: explains lag spikes from the 15 seconds around them.
- **What changed?** compares sessions before and after a driver update, a Windows update or a setting change.
- **Before you play**: a short forecast of what might go wrong today.
- **Play diary**, **Run Cards** to compare a run with a friend, and the **PC Black Box** timeline.

### More

- **Scenes**: a named bundle of settings (refresh rate, power plan, screen colours, overlay and so on) switched on and off together.
- **Voice commands** (off by default): a few fixed phrases with Windows' own speech recogniser, fully local.
- **Explain this**: an optional AI explanation of a finding from a model you run yourself in Ollama. Off until you pick a model.
- **Notifications** (bell in the title bar) and **quick actions** with their own hotkeys.

## Hotkeys

| Hotkey | What it does |
|---|---|
| Ctrl+K | Search |
| Ctrl+Shift+O | Show or hide the overlay |
| Ctrl+Shift+X | Show or hide the crosshair |
| Ctrl+Shift+G | Gamma light |
| Ctrl+Shift+F | Picture filter on or off |
| Ctrl+Shift+F6 | Voice changer on or off |

All of them can be changed. Vizor refuses a key another Vizor feature already uses, and keys Windows owns (Alt+F4, Ctrl+C, anything with the Windows key). If another program already has a key, Vizor tells you instead of failing quietly. Sound, quick-action and microphone hotkeys are set on their own pages.

## The admin helper

Vizor runs as you, without admin rights. These things need admin rights, so a small helper does them:

- starting the bypass (`winws` and its WinDivert driver)
- FPS capture (PresentMon)
- switching the power plan and raising a game's priority
- changing DNS
- power throttling and CPU sets for the advanced boost

**Setting it up.** Settings > Admin helper > **Set up admin helper**. Windows shows one UAC prompt. Vizor registers a scheduled task, "Game Control Center Helper", that runs the app itself with highest privileges. It has no trigger, so it never starts on its own, and it starts at normal priority. **Remove** deletes it again (one more prompt).

<!-- TODO(redesign): the helper setup button may move into the setup wizard; update the menu path. -->

**What it can and cannot do.** The helper accepts only a short, fixed list of commands, each checked against a strict schema. It only runs the `winws.exe` whose SHA-256 was pinned at setup, and only the PresentMon copy whose hash and Intel signature it checked. It cannot run other programs or shell commands, cannot stop processes it did not start, cannot read or write your files, and cannot change gamma. It talks to the app over a private pipe with a one-time 256-bit token and exits when the app quits.

If you set up an older version of the helper and it times out on a busy PC, run **Set up admin helper** once more: older setups started it at below-normal priority.

The helper log is `%APPDATA%\game-control-center\helper.log` (Settings > Admin helper > **Open helper log**). It never contains the token.

## Privacy, safety and honesty

- **Nothing is sent online about you.** No account, no telemetry. Vizor uses the network only for: pings, DNS lookups and route checks you start (or that run while a game runs, if you turned that on); downloads of Zapret or VB-Cable when you click the button (one fixed URL, size and SHA-256 each); and Windows' own signature checks. The AI features talk only to Ollama on `127.0.0.1`.
- **Reports are masked.** The diagnostics report, ISP report, diary and Run Cards mask your user name, computer name, paths and e-mail addresses. Read a file before you share it anyway: masking is pattern based.
- **What reads the screen.** Only the *Full NVIDIA* mode of the picture filter. It copies the whole screen and draws over it. Eye protection, Performance mode, the overlay and the crosshair read nothing on screen.
- **Anti-cheat.** Nothing is injected into any game: no hooks, no DLLs, no game memory is read or written. The overlay and crosshair are separate windows. The only things Vizor does to a game process are look up its PID and, if you asked, change its priority, efficiency mode and CPU set. Even so, some anti-cheats and tournaments forbid overlays, crosshair overlays or screen capture (for example Valorant with Vanguard). **Check the game's rules; you use these at your own risk.** The anti-cheat gate (Games page) can warn about or block features that are documented as risky for a game. "Not documented" means no source says either way. It never means "safe".
- **Everything is put back.** Boost, gamma, DNS, refresh rate, screen colours, app volumes and microphone presets save the value from before first and restore it when the game exits, when the app quits and at the next start after a crash.
- **Honest numbers.** The boost, auto-tune and comparison features only claim a gain when the measurements show one. The Library's game data is rated Medium or Low confidence, never High.
- **Safe mode.** Start with the environment variable `GCC_SAFE_MODE=1` and every system change is replaced by a log line. Reading still works.

**Known limits worth knowing**

- Exclusive-fullscreen games hide the overlay, crosshair and Full NVIDIA filter.
- FPS needs the admin helper. Games that do not present through DXGI or Vulkan give no frames.
- CPU temperature needs LibreHardwareMonitor. Detailed GPU throttle reasons are NVIDIA only.
- Gamma and refresh rate changes apply to the main display only.
- The network monitor measures the servers you choose, not your game's own packets.
- The virtual cable check looks for VB-Audio's cable. Other virtual cable products are reported as missing.

## Where your data lives

Everything is in `%APPDATA%\game-control-center\`. Each feature has its own file with its own version, so a damaged file only affects that feature. A damaged file, or one written by a newer version, is never overwritten silently: the page says so and offers to keep a copy and start fresh.

| File | What it holds |
|---|---|
| `data.json` | Main settings, games, bypass profiles, confirmed program names, saved crosshairs |
| `data.json.v1.bak`, `data.json.v2.bak` | Copies made when an older `data.json` was upgraded |
| `screen.json` | Screen page: your resolution list |
| `screen-color.json` | Screen page: eye protection, picture filter settings and saved filter profiles |
| `display.json` | Refresh rate per game, and the mode to restore while a game holds a change |
| `mic.json`, `mic-engine.json` | Microphone settings, preset per game, and the settings file handed to the engine |
| `voicefx.json` | Voice changer and text-to-speech: devices, effects, voice, saved phrases, hotkey |
| `sounds.json`, `sounds\files\` | Soundboard list and settings, and copies of sounds you chose to copy in |
| `mixer.json` | App volume rules per game, and the volumes to restore |
| `boost2.json`, `boost-compare.json`, `autotune.json` | Advanced boost choices, Compare runs, Auto-tune trials |
| `gamma-restore.json`, `boost-session.json`, `boost2-session.json`, `dns-snapshot.json` | Restore records; they exist only while something is changed |
| `journal.json` | Change history (restore points) |
| `sessions.json` | Last 500 play sessions with FPS summaries and lag incidents |
| `diary.json`, `runcards.json` | Play diary notes, imported Run Cards |
| `netq.json`, `isp-evidence.json` | Network targets and settings, ISP evidence log |
| `bypass-extra.json`, `zapret\` | What Zapret import was made, hostlist undo, sign-in profile; Vizor's own Zapret copy |
| `battery.json` | Battery settings and up to 14 days of level history |
| `health.json` | Hardware health trend (up to 90 daily readings) |
| `tools.json`, `startup.json`, `storage-history.json`, `saferun.json` | Clean-up log, startup-app changes for undo, scan totals, Safe Run runs |
| `scenes.json`, `quick.json`, `conductor.json` | Scenes, quick-action hotkeys, game start-up step order |
| `guide.json`, `notifications.json` | Getting-started state, the last 50 notifications |
| `coach.json`, `nlcontrol.json`, `voice.json`, `blackbox.json` | AI model choice, Quick find sentence history, voice command settings, Black Box settings |
| `helper.log`, `helper.log.1` | What the admin helper and its connection did |
| `*.bak`, `restore-staged\` | Copies made by a restore, and a restore waiting for the next start |

<!-- TODO(redesign): the setup wizard may add a field or file; check src/main/doctor/data-files.ts before release. -->

The **PC Black Box** events are kept separately in `%LOCALAPPDATA%\PCBlackBox\` (one file per day). Doctor > **Back up now** saves the app's own JSON files into one `.gcc-backup.json`; it does not include sound files, the Zapret copy or Black Box events.

## For developers

Vizor is Electron + React + TypeScript, built with electron-vite and pnpm.

### Commands

| Command | What it does |
|---|---|
| `pnpm install` | Installs dependencies. If `node_modules\electron\dist\electron.exe` is missing afterwards, run `node node_modules/electron/install.js`. |
| `pnpm dev` | Starts the app with hot reload. |
| `pnpm build:app` | Builds the bundles into `out\`. |
| `pnpm build` | Stages the three engines (see below), builds the bundles, then the NSIS installer into `dist\`. |
| `pnpm test` | Unit tests (Vitest). |
| `pnpm typecheck` | Strict TypeScript for main, preload and renderer. |
| `pnpm lint` | ESLint with zero warnings allowed. `pnpm lint:floating` also fails on unhandled promises. |
| `pnpm e2e` | Walks every page in a safe-mode dev run and checks headings, console errors, focus, Escape and layout at three window sizes. Takes several minutes. |
| `pnpm contrast` | Checks theme colours against a 4.5:1 contrast ratio. |
| `pnpm presets:index` / `pnpm presets:check` | Validates `resources/game-presets/*.json` and rewrites or checks `index.json`. |
| `pnpm test:coverage` | Lists modules no test imports (no coverage provider is installed). |
| `pnpm smoke:helper` | Starts the real helper unelevated and tests the pipe handshake and allow-list. |
| `pnpm screenshots` | Builds the app and retakes `docs/screenshots` in safe mode. |

There are also many `scripts/*-probe.mjs` scripts that drive one page in a safe-mode dev run against fixtures and save screenshots (audio, sounds, sessions, blackbox, tools, doctor, netq, isp, battery, friendly, voice and more). They do not build the app and only stop processes they started, by PID.

<!-- TODO(redesign): pnpm e2e and the probes may need updating for Basic/Advanced/Debug and the new navigation. -->

### Engines

`pnpm build` needs three separate engine programs that are **not in this repository**:

- `engine-bundle/micboost-engine.exe` (microphone)
- `engine-bundle/vizor-filter-engine.exe` (picture filter)
- `engine-bundle/vizor-voice-engine.exe` (voice changer and text-to-speech)

`scripts/stage-engine.mjs`, `scripts/stage-filter-engine.mjs` and `scripts/stage-voice-engine.mjs` copy each one into `engine-bundle\` and stop the build if the file is missing or its SHA-256 is not the tested build. Point them at your copies with `MICBOOST_ENGINE`, `VIZOR_FILTER_ENGINE` and `VIZOR_VOICE_ENGINE`. The installer ships them as `resources\engine\*.exe`. Without them, `pnpm dev` still runs: the pages that need an engine say where they looked. In safe mode the voice changer uses a stand-in inside the app.

### Safe mode and test variables

| Variable | Effect |
|---|---|
| `GCC_SAFE_MODE=1` | Every system change becomes a log line. No hotkeys, no helper, no devices opened. |
| `GCC_DATA_DIR=<folder>` | Use another data folder. |
| `GCC_*_FIXTURE=<path>` | Safe mode only: feed a page made-up data (library, tools, health, battery, throttle, restore, forecast and others). See the probe scripts for each one. |

### Project layout

| Path | What is there |
|---|---|
| `src/main` | Main process: the controller (what happens when games start and exit), one folder per feature (`boost2`, `netq`, `screen`, `audio`, `mic`, `sounds`, `battery`, `doctor`, `sessions`, `tools`, `zapret` and more), IPC with an allow-list and schema checks. |
| `src/helper` | The elevated admin helper and its command handlers. |
| `src/preload` | The sandboxed preload; exposes only allowed channels. |
| `src/renderer` | The React UI, the overlay and the taskbar bar. |
| `src/shared` | Schemas, pure logic shared by main and renderer, and the texts in `i18n/` (English and Turkish). |
| `resources` | Icons, PresentMon, the game presets and the anti-cheat table. |
| `tests` | Unit tests. |
| `scripts` | Build, staging, screenshot and probe scripts. |

Electron runs with `contextIsolation` on, `nodeIntegration` off and `sandbox` on, a strict CSP, every permission request denied, and navigation and new windows blocked.

### Other apps in this repository

The `nexus/` (process optimizer, C#/.NET 8) and `drivekit/` (disk toolkit, Electron) folders are separate apps with their own READMEs. They share no code with Vizor and are built on their own. Every command above runs at the repository root and concerns Vizor only.

## Licences and credits

- **PresentMon** 2.6.0 by Intel (MIT), shipped unmodified in `resources\presentmon` with its `NOTICE.txt`. The full licence text should be confirmed and included before a public release.
- **Zapret** by bol-van (MIT). **WinDivert** (LGPL-3.0 or GPL-2.0) is used as its own unmodified DLL and driver, not linked. **cygwin1.dll** is the Cygwin runtime (LGPL). Vizor writes a `NOTICE.txt` next to its Zapret copy; it is a summary, not legal advice.
- **VB-Audio Virtual Cable** is donationware by VB-Audio (Vincent Burel), vb-cable.com. Vizor only downloads and starts VB-Audio's own installer when you click.
- **Soundpad** by Leppsoft: Vizor uses its documented remote-control pipe.
- Battery protocols as documented by [HeadsetControl](https://github.com/Sapd/HeadsetControl) and [HaloBattery](https://github.com/HeyOkay/HaloBattery). The taskbar bar idea follows [ZETX BATTERY](https://github.com/wolkansezer/ZETX-BATTERY) (MIT); no code was taken from it.
- Built with Electron, React, lucide, koffi, systeminformation and zod.

This repository does not include a licence file for Vizor itself.
