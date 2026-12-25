# Vizor

**English** · [Türkçe](README.tr.md)

## Game stuttering? Vizor helps find the cause

Open **Doctor › Stutter & drivers**, press **Start the test** and keep playing, ideally where the game stutters. For 60 seconds (or 30, in Advanced) Vizor records how long each driver blocks your processor. Then it names the drivers that blocked it long enough to cause stutter and lists what to try. If no driver is to blame, it says that too, so you can look elsewhere.

![Stutter test result in Vizor: a Wi-Fi driver and a graphics driver are named, each with steps to try](docs/screenshots/stutter-result-warm-stone.png)

*Example result with sample data, not a measurement of a real PC.*

**[Download Vizor for Windows 11](https://github.com/0xmortuex/vizor/releases/latest)**. The installer is not signed yet, so Windows will warn you; see [Get started](#get-started).

Vizor also:

- checks the PC for other causes of trouble, such as failing drives, low disk space and graphics driver crashes;
- closes or pauses the background apps you choose while you play, with a preview of the changes;
- shows FPS, ping, load and temperatures over the game, and can draw a crosshair;
- names the driver behind crackling sound, cleans up microphone noise, and has a soundboard and a voice changer;
- checks step by step why a game, Discord or Roblox does not connect, and offers a fix;
- in Turkey, can get Roblox and Discord through some provider blocks with Zapret, a separate download. It does not work on every connection, and some antivirus programs block Zapret. If yours does, leave your protection on; the rest of Vizor works without it.

**Free and open source** under [GPL-3.0](LICENSE), with no account and no telemetry. The microphone, picture filter and voice engines in the installer are separate programs whose source is not public. Vizor goes online to check for updates (you can turn this off), to look up the newest NVIDIA driver and for network checks and downloads.

**Anti-cheat:** Vizor injects nothing into games and does not read their memory. The overlay and crosshair are separate windows, a boost can change a game's Windows priority, and the Full NVIDIA picture filter captures the screen. Nobody can promise that every anti-cheat accepts this, so check your game's rules.

Vizor does not promise more FPS. The stutter test and some other features need the admin helper, which you set up once with one Windows prompt.

## Get started

[Download the latest Vizor installer for Windows 11](https://github.com/0xmortuex/vizor/releases/latest)

Vizor is developed and tested on **64-bit Windows 11**. Install with `Vizor-Setup-<version>.exe`. Installation is per machine in Program Files; the application normally runs without elevation.

The installer is not signed yet, so Windows warns about it. In Edge: open the download list, point at the file, choose **… › Keep**, then the arrow beside **Delete** › **Keep anyway**. If a blue "Windows protected your PC" page opens, choose **More info › Run anyway**. Windows then shows "Publisher: Unknown" when it asks for permission. Only do this for a file from this repository's releases page.

The setup wizard covers language, appearance and navigation, detail level, requirements, games and startup, followed by a summary. Every step is skippable. Open it again from **Settings › Setup wizard**. Existing profiles get a dismissible banner rather than a forced setup flow.

![Setup wizard](docs/screenshots/wizard-look.png)

Optional requirements depend on the features you use:

| Requirement | Used for |
| --- | --- |
| Admin helper | Elevated operations, including PresentMon capture and some boost and network changes. Set it up from Settings or the wizard. |
| VB-Audio Virtual Cable | Routing processed microphone audio, soundboard output and voice effects to a game or call. |
| Zapret | Bypass profiles. The installer downloads a pinned release and verifies it. |
| LibreHardwareMonitor | Additional hardware readings, including temperatures Windows does not expose directly. |
| Ollama | Optional local explanations and storage chat. |

Upgrading from Game Control Center, the older name of this app? Read [docs/UPGRADING.md](docs/UPGRADING.md).

## Navigation and search

| Group | Pages |
| --- | --- |
| Play | Dashboard, Games, Library |
| Performance | Game boost, Network, Bypass |
| Display | Screen, Overlay, Crosshair, Gamma light |
| Sound | Audio |
| Devices & health | Battery, Doctor, Tools, Sessions |

Settings sits at the bottom of the navigation and is split into groups: General, Appearance, Notifications, Startup & tray, Hotkeys, Integrations, Data & backup, Updates and About. The grouped sidebar is the default. **Settings › Appearance › Navigation layout** also offers an icon rail with a section panel.

A live status bar above every page shows the running game, FPS, the microphone, the bypass and the last Doctor result. Click a part to open its page. Choose Full, Compact or Hidden under **Settings › Appearance › Live status bar**.

**More options (n)** at the end of a section holds that section's rare options and shows how many are inside. It opens by itself when one of them needs a look. Basic and Advanced still decide which options exist.

The **Basic / Advanced** switch is in the sidebar footer and Settings. Debug is separate and only applies while Advanced is enabled. Library, Gamma light, Tools and Sessions are listed in Advanced and remain reachable through search in Basic.

Press **Ctrl+K** to search pages, settings, features and your games. A setting result selects the relevant page and section, opens folded details, then highlights the control. Results above your current level ask you to enable that level first.

![Search](docs/screenshots/search.png)

## Play and performance

**Dashboard** shows how ready the PC is as a ring, with the fixes below it, and your games as short rows. Advanced adds connection graphs, recent sessions and additional status cards.

![Vizor with the Warm Stone theme](docs/screenshots/dashboard-basic-warm-stone.png)

**Games** lists games as rows with Play, Boost and Open. Boost applies the chosen Safe, Competitive or custom tweak selection immediately while the game runs; otherwise the button explains why it is disabled. **Open** shows the game's own page (Games › the game) with Play and Boost at the top, the boost presets as cards, bypass and overlay choices, and a per-game profile with a preview of stretched resolutions. Automatic boosting and individual tweak switches are under the profile's More options; crosshair and anti-cheat choices are further down the page. Bypass, overlay and crosshair selections take effect at the next game start. **Library** detects installed games and presents available presets, their evidence and their limitations. A game without a matching preset can still have a basic profile.

![Games list in Warm Stone](docs/screenshots/games-rows-warm-stone.png)

![A game's own page](docs/screenshots/game-page-warm-stone.png)

![Library](docs/screenshots/library-advanced-warm-stone.png)

**Game boost** separates reviewing changes from applying them. Basic shows a round push-to-start button that lights up while the boost is on, a summary and preview controls. Recommended setup offers a starting point. Advanced exposes individual tweaks, the background-app picker, Auto-tune, Quick test and Compare; Debug adds raw settings and recorded values.

Closing an application differs from pausing it: review the list before applying. Some changes persist until you undo them, and the preview identifies those separately. A boost is not a promise of higher FPS—compare measurements on the same game and workload.

![Game boost](docs/screenshots/boost-basic-warm-stone.png)

**Network** in Basic shows Fix my connection, a plain connection status and the DNS in use, with Restore DNS when Vizor changed it. Advanced adds sections for ping, connection quality, DNS selection and benchmarking, diagnostics, ISP reports and Wi-Fi checks; Debug adds the raw adapter and ping data. Search selects the relevant section before highlighting a setting.

**Bypass** manages Zapret profiles and their start/stop controls. Profile arguments and additional management tools are advanced options; logs belong to Debug. A separate Zapret installation is required.

## Display

**Screen** separates Resolution from Picture filter. Resolution offers listed modes, return-to-previous controls and advanced custom-resolution management. A rejected NVIDIA custom resolution is reported; Vizor does not automatically retry it at 60 Hz.

Picture controls include eye protection, ready-made looks and two modes:

- **Performance** uses the Windows color filter and leaves NVIDIA panel settings alone.
- **Full NVIDIA** captures and redraws the screen. Check the game's rules before using screen capture or overlays, particularly with anti-cheat software.

Detailed sliders, saved profiles and engine-path controls are advanced options. The filter engine is a separate local project.

![Screen](docs/screenshots/screen-basic-warm-stone.png)

**Overlay** offers appearance, opacity, hotkeys and metric switches. Advanced adds frame-time and lag information; capture diagnostics are in Debug. FPS capture uses PresentMon through the helper.

**Crosshair** includes a designer, preset library, per-game choices and native-game helpers. Overlays do not work in every fullscreen mode, and each game's rules still apply. **Gamma light** provides presets and a custom curve, with its own restore/off controls.

## Sound

Audio brings together **Microphone**, **Soundboard**, **App volumes**, **Routing and devices**, **Hotkeys** and **Voice changer** in one side list. Routing and Hotkeys are advanced sections and are also reachable through search.

Microphone presets and device choices come first. Additional processing controls, startup behavior and engine import settings are under Advanced; live diagnostic details are under Debug. The input watcher can restart processing after a USB microphone disappears and returns.

For calls and games, select the virtual cable's output as the receiving application's microphone. Routing help explains which end to choose. Use the microphone test to check the route.

The Voice changer section includes effects, devices, text-to-speech and saved phrases. Speak can filter installed voices by English or Turkish; selecting Turkish chooses a Turkish voice such as Microsoft Tolga. If a language has no installed voice, the page links to Windows Speech settings. It uses a separate voice engine and reports engine availability or conflicts on the page.

![Audio](docs/screenshots/audio-basic-warm-stone.png)

## Devices, health and history

**Battery** shows supported wireless devices, charge state, estimates and notifications. Advanced adds history charts. Support depends on the device's USB protocol.

**Doctor** gives an overall result and lists what to fix first, each with what to do and a fix button; a check that can only be fixed outside Vizor says so. Advanced adds the folded passed checks, hardware health and backups; Debug adds capture diagnostics and report export. Past check-ups are kept, and History tracks changes and restore actions.

![Doctor](docs/screenshots/doctor-basic-warm-stone.png)

**Tools** separates Cleaner, disk space, memory, startup and Safe Run. Destructive operations retain their preview and confirmation steps. Cleaner logs are in Debug; Safe Run depends on Windows Sandbox support.

**Sessions** shows play time, per-game totals and history. Advanced adds recording and comparison controls. Reports describe recorded evidence; missing measurements are not treated as proof of a cause.

## Appearance

Warm Stone uses medium-tone brown-gray surfaces, warm ivory text and muted sand accents. Other themes remain selectable, including Winter, Christmas and Ice with snow inside the Vizor window. Settings › Appearance offers theme, navigation layout, interface size and the live status bar; Advanced adds fonts and Soft/HUD styles. Contrast tests cover text and component boundaries.

The [offline theme picker](docs/theme-picker.html) previews colors without changing the installed application. The approved Visor V mark is available as [SVG](resources/vizor-logo.svg); `pnpm icons` regenerates the app and tray PNGs from the shared geometry.

## Data and privacy

Profiles and history are stored locally. Vizor has no account or telemetry service. Network features perform the requests described by their controls; dependency installers download vendor files, and optional AI features communicate with local Ollama.

Doctor backups contain supported app configuration files. They do not bundle sound files, the Zapret installation, private engines or the separate PC Black Box event store. Restore validates a backup and stages it for the next start. Keep an external backup before replacing an installation.

Diagnostics and shared reports mask common identifying information. Review exports before sharing them: pattern-based masking cannot identify every possible secret.

The backup file list is maintained in [src/main/doctor/data-files.ts](src/main/doctor/data-files.ts). Wizard progress is stored in `guide.json` alongside the other app data. Legacy on-disk format markers remain supported for compatibility.

## Development

Electron, React and TypeScript, built with electron-vite and pnpm. Run commands from the repository root:

```powershell
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build:app
```

| Command | Result |
| --- | --- |
| `pnpm dev` | Development app with hot reload. |
| `pnpm build:app` | Main, preload and renderer bundles in `out`. |
| `pnpm build` | SHA-256-verified engines, application build and installer in `dist/vizor`. |
| `pnpm test` | Vitest suite. Timing-sensitive Windows process and capture tests may need isolated reruns. |
| `pnpm contrast` | Theme contrast checks. |
| `pwsh -File scripts/release.ps1` | Release: version from the commit points, changelog date, build, SHA-256, tag, push and GitHub release. Write the version's changelog entries first. |
| `node scripts/readme-screenshots.mjs` | The README pictures in `docs/screenshots`, from a safe-mode instance; build first. |
| `node scripts/redesign-screenshots.mjs --out <folder>` | Safe-mode page captures; build first. |
| `node scripts/theme-picker.mjs` | Offline theme-review HTML. |
| `pnpm icons` | Reproducible app, tray and SVG logo assets. |

The screenshot harness uses temporary data and an installed-game fixture, and closes only its own instance. These captures demonstrate layout, not real microphone sound or successful system changes. Development switches are `VIZOR_*` environment variables (for example `VIZOR_SAFE_MODE=1` and `VIZOR_DATA_DIR`); the earlier `GCC_*` names are no longer read, and the renderer bridge is `window.vizor` only.

### Private engines

The microphone, filter and voice executables are staged by `scripts/stage-*.mjs`. Staging fails if a required file is absent or does not match its pinned SHA-256. Environment overrides select local executable paths.

Filter shaders, `ref_frames.npz` and `ses_motor.py` must never enter this public repository. The local `vizor-filter-engine` and `vizor-voice-engine` projects contain those sources. This repository contains the integration code.

### Code layout

| Directory | Responsibility |
| --- | --- |
| `src/main` | Services, persistence, IPC and Windows integration. |
| `src/helper` | Elevated operations through an allow-listed helper. |
| `src/preload` | Sandboxed renderer bridge. |
| `src/renderer` | Main UI, overlay and related windows. |
| `src/shared` | Schemas, pure logic, branding, themes and language catalogs. |
| `resources` | Icons, presets and bundled resources. |
| `tests`, `scripts` | Automated checks and development tooling. |

Read [docs/DESIGN.md](docs/DESIGN.md) for levels, navigation, search registration and components. Application text belongs in both language catalogs with identical keys; Turkish uses formal address.

## Contributors

- [@aligorgu10](https://github.com/aligorgu10): author of [Pivot](https://github.com/aligorgu10/Pivot); several of Vizor's features are inspired by Pivot, with permission.
- [@herakx51](https://github.com/herakx51)

## License and third-party software

Vizor's repository is licensed under [GNU GPL version 3](LICENSE).

Third-party dependencies and separately supplied engine binaries retain their own licenses. PresentMon, Zapret, WinDivert, VB-Audio Virtual Cable, Soundpad, RNNoise (BSD-3-Clause, used for noise suppression inside the voice engine) and DeepFilterNet (MIT or Apache-2.0, with its DeepFilterNet3 model, used for Strong (AI) noise suppression inside the voice engine) (notices in `resources/notices`) retain their respective notices and terms. Check the notices accompanying a distributed build. This repository's license does not relicense those components or publish private engine sources.
