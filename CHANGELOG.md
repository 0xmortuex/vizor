# Changelog

Every release has one `## <version> - <date>` entry, newest first. The app shows the entry of the
version it runs once on the Dashboard ("What's new") and all entries in Settings › Updates.
CHANGELOG.tr.md has the same entries in Turkish; the app shows the file of its language. The entry of the
next version may be written before the version in package.json is raised; it gets its date at release.

## 4.6.98 - 2026-12-29

This version shows how to fix an error right where it appears, often with one button.

### Errors

- Errors now come with help: a button when Vizor can fix the cause, otherwise short steps. This also covers notifications and the bell.
- When the bypass cannot start, the error offers what is missing, such as **Download Zapret** or **Set up admin helper**.
- **Try again** repeats what you just did, so you do not have to find the button again.
- When the app volumes file or the Quick find file is damaged, **Keep a copy and start fresh** is now in the error itself.
- When nothing else helps, the error leads you to **Report a problem**. Nothing is sent by itself.

### Fixes

- Starting fresh no longer sets a healthy settings file aside only because another program was using it when Vizor started. Vizor reads the file again first.
- When a settings file comes from a newer Vizor, the error now offers **Check for updates**.
- Error messages no longer begin with technical text such as "Error invoking remote method".

Choose **Restart to install** or download **Vizor-Setup-4.6.98.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.6.56 - 2026-12-26

This version asks before you uninstall whether to undo Vizor's Windows changes, lets you report a problem from the app, and uses far less memory.

### Uninstalling

- When you uninstall Vizor, it now asks first: **Undo them first**, **Uninstall anyway** or **Cancel**. An update never asks.
- **Undo them first** opens the new card "Before you uninstall Vizor" in Settings › Data & backup. It lists the changes that are still on and undoes them with one button. What Vizor cannot undo, such as an NVIDIA custom resolution, is listed with the reason.
- The uninstaller now lets Vizor close properly, so a running boost is put back first. It also removes Vizor's two admin tasks, the admin helper's folder and "Start with Windows". Your settings stay.

### Report a problem

- **Report a problem** in Settings › About, and next to errors of the FPS capture and the DPC test, saves a report and opens a GitHub form. Nothing is sent by itself. The form is public and needs a GitHub account.
- The report hides your name, folders and addresses. It can still show names of games, programs, scenes and profiles, so read it before you post it.

### Performance

- The microphone, voice changer and picture filter each use about a tenth of the memory they used before. On a 12-core test PC, the microphone went from 782 to 75 MB.
- When a microphone stays silent, Vizor now waits longer between restarts, up to 5 minutes. Before, it restarted every minute.

### Fixes

- Vizor's checks of signatures and files now work when Vizor is started from PowerShell 7.

Choose **Restart to install** or download **Vizor-Setup-4.6.56.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.5.97 - 2026-12-23

This version fixes Vizor staying hidden after an update.

### Updates

- After **Restart to install**, Vizor now always opens its window again. Before, it stayed hidden in the tray if "start minimised" was on, so it looked as if it had not restarted. Opening Vizor yourself and starting it with Windows still follow your settings.

Choose **Restart to install** or download **Vizor-Setup-4.5.97.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.5.84 - 2026-12-22

This version tells you about a new Vizor version on every page, not only in Settings › Updates.

### Updates

- When an update is downloaded, a bar at the top of every page offers it: **Restart to install**, **What's new** (opens the release notes in your browser) or **Later**. Later hides the bar until Vizor starts again. The bar stays hidden while a game runs.
- Vizor also looks for updates every 6 hours while it is open, but not during a game. Before, it only looked when it started. You can turn off automatic updates in Settings › Updates.

Choose **Restart to install** or download **Vizor-Setup-4.5.84.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.5.63 - 2026-12-22

This version adds five checks that tell you what went wrong while you were playing.

### Bypass

- A new **Test** button on the Bypass page checks whether Roblox and Discord are reachable while the bypass runs.

### Sessions

- If a game crashes or runs slowly in the first session after an update, Vizor marks that session, tells you once and says the update is the likely cause. "Slowly" means at least 20 % fewer FPS than that game usually has.
- If your controller disconnects during a game and comes back within 2 minutes, the session shows how often and when. This works with Xbox-compatible controllers.
- Several notes on one session now have a line of their own. Before, the second one could shrink to an empty circle.

### Doctor

- When an audio or network driver changes, the Doctor shows it for 14 days, and "What changed?" lists it too. It names Windows Update only when the Windows log proves it. The first start of this version records your current drivers, so changes show from then on.
- The Doctor warns when game or save folders are inside OneDrive while OneDrive is running, because syncing them while you play can cause stutter.

Choose **Restart to install** or download **Vizor-Setup-4.5.63.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.4.66 - 2026-12-20

This version fixes what went wrong on a brand-new Windows 11 PC, plus a list of smaller gaps.

### First start

- The microphone, voice changer and screen filter engines now get up to 5 minutes for their first start, because Windows checks the files first. Before, they stopped with an error after 30 seconds. Later starts are quick.
- The setup wizard says "Skipped" for steps where nothing was set up.
- If you cancel a Windows admin prompt, Vizor now says so and nothing is changed.
- Vizor no longer reports a VB-Audio Virtual Cable error on a PC without sound devices.

### Admin helper and bypass

- On a standard Windows account, Vizor explains that the admin helper cannot work there, before any password is asked. The rest of Vizor works.
- If an antivirus removes the Zapret download, Vizor says so instead of blaming the disk. Leave your protection on: the bypass cannot be used on a PC where the antivirus blocks Zapret.
- If the start at sign-in no longer matches the Zapret files, the Bypass page says it needs a repair. "Set up again" in Settings › Admin helper repairs it.

### Putting things back

- Game boost, scenes, the app volumes and the limiter keep their undo records if Vizor closes unexpectedly, and they recognise a program that was closed and opened again.
- If an update was not installed, for example because the admin prompt was refused, Vizor tells you at the next start.

### Cleaning up

- Uninstalling Vizor now also removes its admin tasks, the start with Windows and the 223 MB copy of the installer. Your settings stay.
- Temporary engine files are cleared when Vizor starts.
- The old Game Control Center card also finds and removes the old app's leftover Windows tasks.

Choose **Restart to install** or download **Vizor-Setup-4.4.66.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.4.53 - 2026-12-20

### Zapret import

- **Review and import** now shows the files directly below the download button in the setup wizard, on the Bypass page and in the network troubleshooter. You can stay in Basic mode.
- Check the file names, sizes and SHA-256 values, then tick the box and confirm the copy. If checking or copying fails, the error appears beside the controls so you can retry.

Choose **Restart to install** or download **Vizor-Setup-4.4.53.exe** for 64-bit Windows 11. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.4.40 - 2026-12-20

### Updates

- The taskbar battery bar no longer reopens as Vizor quits, so it won't block the next update.
- A small progress window shows the installation in English or Turkish. The installer skips a second copy of the app files to save time.

### Admin helper

- If Vizor asks you to set up the helper again, go to Settings › General › Admin helper › Set up again. This now works in Basic mode even when the helper is connected.
- The next request uses the new settings without restarting Vizor. Stop any running bypass before setup.

Choose **Restart to install**. If your current version gets stuck, turn off taskbar battery levels, quit Vizor from the tray and run **Vizor-Setup-4.4.40.exe** (64-bit Windows 11). You can turn the levels back on after updating. The installer is unsigned, so Windows may show a SmartScreen warning.

## 4.4.0 - 2026-12-17

A big update: one bypass for Roblox and Discord, crash and lag finders, game save backups, and a safer admin helper.

### Roblox and Discord
- One switch, "Start for Roblox and Discord", and one profile, "Roblox + Discord", now cover both. The separate built-in Discord profile is gone; games, scenes and sign-in start that used it now use this one. Profiles you made are kept. Your old switches are carried over, and the old settings files are kept as backups.
- Discord Clips: when Discord's clip recorder uses 10% or more of a CPU core for at least a minute while you play, Vizor tells you once per game ("Don't tell me again" turns it off; turn it back on in Settings › Notifications). The session gets a "Discord Clips" chip in Sessions › History.

### Find what goes wrong
- Crashes: when a game crashes, Vizor shows what failed (the game, the graphics driver or Windows) in a notification, in Sessions › History and in Doctor › Crashes. After two or more crashes in the game's own files within 30 days, "Verify game files" appears.
- Start check: a game that closes right after starting is checked for missing Microsoft runtimes, and Vizor names the one to install.
- Memory leak watch: a game whose RAM or graphics memory climbs steadily gets a "Memory leak" chip and a line in Sessions › History.
- VRAM full: the live bar shows a chip after 30 seconds of full graphics memory, and the session gets a note.
- Driver verdict: after a graphics driver change Vizor compares each game before and after (Doctor row and Insights card). The first session after a driver change or a shader clean counts as a warm-up.
- Temperatures over the months: GPU and CPU temperatures at high load, month by month, with a Doctor dust check.
- Network: "Ping by time of day" shows your usual ping for each hour. On Wi-Fi, network scans are a fourth lag-spike cause, and "Pause scanning while I play" stops them during games.
- Doctor: mouse acceleration is checked, with a Turn off you can undo in Doctor › History. New Windows Security rows: real-time virus protection, and games that ransomware protection stopped from saving.

### New
- Game save backup: your saves are copied after each session (setup wizard, Settings, or per game) and can be restored. Game settings files are backed up with them.
- While this game is in front (on the game's page, all off by default): keep the mouse on this monitor, turn off the Windows key, no Sticky Keys popup. Back to normal the moment you Alt+Tab or the game closes.
- Your recap has a Week / Month switch on the Sessions page.
- Doctor › Mouse & controller has a guided stick and trigger test.
- After a graphics driver update, one notification points to the shader caches in Tools › Cleaner.

### Safer
- The admin helper only talks to the real Vizor, only sets the DNS servers Vizor offers, runs the bypass only from a checked copy in Program Files, and refuses an install folder a normal program could change. Set up the admin helper again after updating; if the bypass started at sign-in, switch that off and on once.
- Vizor.exe can no longer be used to run other JavaScript or be opened for remote debugging.

### Fixed
- Saves restore and the core parking debug line no longer crash on their dates.
- Driver versions are shown the NVIDIA way (591.44) in the crash finder.

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-4.4.0.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.

## 4.0.27 - 2026-12-16

Four new features: a mouse and controller check, shader cache cleanup, sharing a game's setup as a code, and a weekly recap.

### New
- Doctor › Mouse & controller: press "Test my mouse" and move the mouse over the window for 5 seconds. Vizor shows its report rate (Hz) and how steady it is, and the Doctor warns when it is below 500 Hz. Connected Xbox-compatible controllers are listed; Windows does not report a controller's rate, so Vizor cannot measure it.
- Tools › Disk cleaner can now clear more shader caches: NVIDIA's PerDriverVersion cache, Steam's shader cache in every Steam library, and NVIDIA's system-wide cache (this one needs the admin helper). Every time you clean a shader cache you tick "I understand games rebuild these and may stutter at first" first.
- Share a game's setup: Share on a game's page gives a code with its boost, tweaks, overlay, gamma, resolution and picture look. Your paths, devices, bypass, microphone and closed apps are left out. Games › Import a setup shows what a code would change, and nothing changes until you press Apply.
- Your week: from Monday, the Dashboard shows last week's play time, average FPS and stutter score next to the week before, and how many tweaks Vizor put back after Windows undid them. "Got it" hides it until next Monday; it stays on the Sessions page all week. One notification a week tells you it is there, never while you play.

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-4.0.27.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.

## 3.9.20 - 2026-12-16

A small fix for the setup wizard.

### Fixed
- Setup wizard, Pick your look: the "Winter themes" heading is on its own line again, above its description.
- The same step now says you can change the look later in Settings › Appearance; it named a place that no longer exists.

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-3.9.20.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.
## 3.8.99 - 2026-12-15

Two fixes for the Tools page.

### Fixed
- Space viewer: a drive locked by BitLocker no longer stops the whole drive list with "Unknown system error". The locked drive is left out until you unlock it.
- Disk cleaner: a damaged app package (an .asar file) left in your Temp folder by an installer no longer stops the scan with "Invalid package". It is now treated like any other file.

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-3.8.99.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.

## 3.8.86 - 2026-12-14

A redesigned Vizor: a live status bar on every page, simpler pages with rare options folded away, a push-to-start boost button, and tools that find what makes your game stutter. The version jumps from 2.4 to 3.8 because Vizor's version counts every change since the first release, and this update has a lot of them.

### Simpler pages
- A live status bar above every page shows the running game, FPS, your microphone, the bypass and the last Doctor result. Click a part to open its page. Choose Full, Compact or Hidden under Settings › Appearance › Live status bar.
- Rare options sit under "More options" at the end of a section, with the number of options inside. It opens by itself when one of them needs a look. Basic and Advanced still decide which options exist.
- The side menu has coloured group icons and shows the Doctor's result.
- Home shows how ready your PC is as a ring, with the fixes below it, and your games as short rows.
- Every game has its own page (Games › the game) with Play and Boost at the top, the boost presets as cards, and a preview of stretched resolutions.
- Audio has one side list for all its groups. The Doctor lists what to fix first, each with what to do and a fix button; a check that can only be fixed outside Vizor says so. Passed checks are folded (Advanced), and past check-ups are kept.
- Fixed: opening the microphone step of the setup no longer stopped the microphone level meters elsewhere in Vizor.

### New look
- Every page has a new, tidier layout: a status card at the top, settings lined up in one column, one short line per setting with details under More, and side menus on long pages.
- Settings is split into groups (General, Appearance, Notifications, Startup & tray, Hotkeys, Integrations, Data & backup, Updates, About). Search still finds every setting and opens its group.
- Game boost: a round push-to-start button that lights up when the boost is on.
- New themes: Winter, Christmas and Ice, with snow falling inside the Vizor window (never over games; it stops while you play). Choose the amount under Settings › Appearance.
- The Dashboard's readiness card has a Got it button: it stays hidden until something new or worse is found.

### Faster
- Find what causes stutter (Doctor page): records 30 or 60 seconds while you play and names the driver that blocks your processor, for example your Wi-Fi or graphics driver, with a fix for that kind of driver. Needs the admin helper.
- What limits your FPS (Overlay page): a new overlay row shows CPU-limited, GPU-limited, Balanced or FPS cap while you play.
- After a game, the recap shows what limited your FPS over the match and a stutter score compared with your last 10 sessions of that game.
- Tweaks Windows undid (Doctor page): Vizor notices when Windows Update or another app changes back one of Vizor's tweaks and offers to re-apply it, or re-applies it by itself if you choose.

### Sound
- Each app's device (Audio › App volumes): send each app to its own output, for example Discord to your headset and the game to your speakers, without VB-Cable. A game's rule can switch devices while it runs; everything goes back when it closes.
- Headphone EQ by model (Audio › App volumes): search your headphone model and Vizor applies a correction EQ from the AutoEq project so it sounds neutral. It works together with Game EQ. Needs the free Equalizer APO.
- Find the cause of audio crackle (Audio › App volumes): the same test as the stutter finder, explained for crackles and pops.
- When Windows can't open your microphone for apps, Vizor now says so on the Audio page, names the audio effect plugins on it (such as Voice Clarity or Sonar), and offers to open its sound settings or restart Windows audio.
- The voice changer no longer starts with the virtual cable's own recording end as its microphone (that made a loop and an error). Microphone errors are now in plain words instead of error codes.

### Games and display
- Auto boost (Game boost page): boosts a game by itself when it starts and puts everything back when it closes. Off unless you turn it on.
- Bypass starts by itself while Roblox (or Bloxstrap, Fishstrap, Voidstrap, Corestrap) runs and stops after it closes. The same for Discord is available but off. You can turn both off on the Bypass page.
- Resolution changes now ask you to keep them within 15 seconds; otherwise the old resolution comes back, also after a crash. One-click stretched sizes: 4:3, 5:4 and 16:10.
- Vizor's hotkeys switch off while VALORANT runs and come back when it closes. You can turn this off under Settings › Hotkeys.
- An eye protection hotkey (Screen, Advanced), and a This PC card (Doctor page and setup) that shows your graphics card, monitors and microphones and which features work on your PC.
- Some features are inspired by Pivot by aligorgu10. Thanks!

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-3.8.86.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.

## 2.4.41 - 2026-12-07

Cleaner voices on both ends of a call, push to talk, and more control over how your PC runs games.

### Sound
- Strong (AI) noise suppression: on Audio › Voice changer, set Noise suppression to Strong (AI) to remove more background noise than Standard. It uses about 20% of one CPU core and adds about 40 ms of delay (Standard: about 10 ms). Standard stays the default.
- Clean up teammates (Audio › Voice changer): removes keyboard clicks and background noise from what you hear in Discord. It needs a second virtual cable (VB-Audio Hi-Fi Cable or VB-Cable A+B); Vizor shows the steps, including which output to choose in Discord. It adds about 30–60 ms to what you hear; the card shows the real delay.
- Push to talk (Audio › Microphone): hold a key or a controller button to open your microphone in every app at once.
- Loudness limiter (Audio): turns down sudden loud sounds from chosen apps, with an optional maximum volume.
- Game EQ for footsteps (Audio, and per game on the Games page): boosts the sounds that matter in a game. Needs the free Equalizer APO.
- Fixed: a headset microphone that went silent after Windows reconnected it stayed silent until you pressed Stop and Start. Vizor now restarts it by itself after 10 s, again after 30 s and then every minute until sound comes through. It only restarts while no sound arrives, so it never cuts you off.

### Games
- CS2 kill clips (Settings, next to OBS): saves a clip of each of your kills with OBS's replay buffer. Needs CS2 and OBS with the replay buffer on.
- Hide crosshair while aiming (Crosshair page): hides Vizor's crosshair while you hold the aim button.
- Latency badges (Overlay page): show whether a game's frames go straight to the screen or through the Windows desktop compositor, which adds delay.
- NVIDIA driver settings per game (Games page): low latency mode, FPS cap and Resizable BAR for one game. Needs the admin helper.
- CPU settings per game (Games page): core parking, boost mode and energy preference while the game runs; your settings come back afterwards.

### Faster
- Keep background apps light while playing (Game boost page): caps the CPU use of apps you choose, such as a browser, while a game runs. The cap is removed afterwards, even after a crash.
- Foreground scheduling (Game boost page): choose how Windows shares CPU time with the game, and compare two settings with an A/B test.
- Interrupt mode (MSI) on the Doctor page (Advanced): see which devices use MSI mode and switch it for your graphics card and other devices, with a restore point and an undo file. Needs the admin helper and a restart.

### Install or upgrade
If you have 2.4.37 or newer, Vizor offers this update by itself: click Restart to install. Otherwise download **Vizor-Setup-2.4.41.exe** below (64-bit Windows 11). Not code-signed yet, so SmartScreen may warn: More info › Run anyway.

## 2.4.40 - 2026-12-07

Cleaner voice in calls, a lighter Vizor, and fewer lag spikes from downloads.

### Sound
- Noise suppression: on Audio › Voice changer, switch on Noise suppression to remove keyboard clicks, fans and background hum before your voice reaches Discord or a game. It adds about 10 ms of delay and little CPU. Strength is in Advanced. Turn off Discord's own noise suppression so the two don't stack.

### Games
- Controller for the quick panel: on the Overlay page, switch on Use a controller, then hold View + Menu for half a second in a game. The d-pad or left stick moves, A runs a tile, B closes. Works with Xbox and other XInput controllers. Games still see the buttons you press.
- Pause downloads while I play (Network page, off by default): while a game runs, Vizor limits Windows Update and Microsoft Store background downloads and puts your setting back afterwards, even after a crash. It needs the admin helper. For Steam and Epic, Vizor shows whether their downloads keep running during games and where to change that.
- If your ping spiked during a game and the network was busy, the recap suggests pausing downloads.

### Vex
- Tell Vex what I'm playing (Settings › Vex link, off by default): Vex turns on its Game mode while you play and its Streamer mode while OBS streams. Vex's own Vizor link setting must be on too.

### Faster
- Vizor uses about 70–80% less CPU while it runs in the background: live ping no longer starts a new program every second, the Dashboard stops pinging while Vizor is hidden, and the overlay reads the graphics card with one long-running reader.
- Settings at the Debug level shows how much memory and CPU Vizor itself uses.

## 2.4.39 - 2026-12-07

Fixes and safer advice.

### Games
- Valorant, League of Legends and FACEIT players: Vizor no longer suggests turning Memory integrity off. If it is off and your game needs it, Vizor says so and shows the exact Windows setting.
- App volumes for a game now live in one place, Audio › App volumes. The game profile panel edits the same rule. Volumes saved in a 2.4.38 game profile are moved there once, and Vizor tells you if one was dropped because the game already had a rule.
- The game recap is saved even when Vizor cannot read what was recorded; it says what went wrong instead of losing the recap.

### OBS Studio
- The replay buffer length now shows with OBS in any language, after the replay buffer starts.
- Pausing a recording no longer hides the REC dot.
- If you remove Vizor in OBS's WebSocket session list, it no longer reconnects by itself.
- Clearer messages when the replay buffer is off or not running.

### Shortcuts
- The overlay, gamma and crosshair keys are now checked against all other Vizor keys when you save them.
- In All keyboard shortcuts, changing the soundboard overlay key checks its number keys before saving.

### Fixes
- Status badges on the Boost and Doctor pages no longer get cut off in Turkish.
- Copying a run card's share code now reports a failure instead of failing silently.

## 2.4.38 - 2026-12-07

OBS works with Vizor now, the game recap tells you why a game lagged, and a quick panel puts your switches over the game.

### OBS Studio
- Connect Vizor to the OBS you already use (Settings › OBS Studio). Your OBS password is stored encrypted and is never put in a backup.
- Per game: start recording or the replay buffer and switch to a scene when the game starts. When it closes, Vizor stops only what it started and puts your scene back.
- Clip key: saves the last seconds of your replay buffer. The game recap lists your clips with an Open folder button.
- The in-game overlay can show a REC dot and dropped frames. The recap says when OBS dropped frames because the encoder was overloaded.

### Games
- What slowed you down: the recap names up to 3 moments when FPS or ping got worse, with what Vizor recorded at that moment (for example a program using the CPU, or the graphics card slowing itself down). If no cause was recorded, it says so and tells you what to turn on.
- Quick panel: press Ctrl+Shift+Q in a game (off until you switch it on, on the Overlay page) for boost, crosshair, microphone, voice changer, eye protection, colour vision and screen filter. Works with the arrow keys and Enter; Alt+Tab closes it. Not in exclusive fullscreen.
- Sound in game profiles: switch the Windows output device, the voice changer preset and app volumes (for example Discord 60%) for each game. Everything goes back when the game closes, even after a crash.

### Notifications and shortcuts
- Quiet while I play (Settings › Notifications, off by default): Vizor holds its popups during a game and shows one summary afterwards. Anti-cheat and safety warnings still show. For Windows' own popups, the card shows where Windows can turn on Do not disturb while you play.
- Change any Vizor shortcut right in All keyboard shortcuts. If another Vizor action already uses the key, Vizor asks before taking it.

### Fixes
- When Windows can't report your DNS settings, the error now says why instead of showing Vizor's internal script.
- Opening several network pages quickly no longer makes the DNS read time out: reads that overlap now share one check.
- Doctor no longer warns when you turned automatic backups off yourself.
- The updater now uses the renamed vizor repository on GitHub.

## 2.4.37 - 2026-12-07

A big one: Vizor can now update itself, back up your settings on its own, start your games for you and tune your PC in one click.

### Updates
- Vizor looks for a new version when it starts and downloads it in the background. Nothing is installed until you click Restart to install. You can turn automatic checking off in Settings › Updates.
- After an update, the Dashboard shows what's new in that version once. See all changes lists every version.
- Release notes are now in Turkish too.

### Games
- When I play this game: on the Games page, pick a resolution, picture look, eye protection, crosshair and boost for each game. Vizor switches them on when the game starts and puts everything back when it closes, even after a crash. In Advanced you can add a microphone preset.
- Play from Vizor: a Play button on the Games and Library pages gets the game's profile and boost ready first, then starts it through Steam, Epic, Riot, Roblox or the game's own program. Everything goes back once when you close it.
- Last game recap: when a game closes, the Dashboard shows play time, average FPS, 1% low and ping. If boost was on, it also tells you whether boost actually helped compared with your recent games without it.

### Network
- Fix my connection: tell Vizor what isn't working (Discord, Roblox, a game or everything). It checks your internet, DNS and the servers involved, finds the likely cause and offers one fix, then tests again. Nothing changes until you press the fix button.
- The Network page is now in Basic: Fix my connection, a live ping with a plain verdict, and which DNS you use.

### Sound
- Voice presets in the voice changer: Natural, Robot, Radio, Deep, Chipmunk and Echo / Cave. Preview each one in your headphones; the preview is never sent to your call.
- Soundboard overlay in game: hold a key (Ctrl+Shift+S by default, off until you switch it on) to show your soundboard pads over the game, then click a pad or press its number. Works in borderless and windowed games, not in exclusive fullscreen.
- Audio device disconnects: Vizor counts how often your USB headset or another audio device drops out. If it happens more than twice a day, it offers to turn off USB power saving for that device. You can undo it in Doctor › History.
- After your headset reconnects, pressing Start on the microphone now works: Vizor looks for your devices again first and names a missing one instead of failing with an error code.
- The voice changer now uses a faster Windows audio path: about 40–60 ms from mic to call instead of about 400 ms.

### Crosshair
- Share codes: paste a crosshair code from a friend, check the preview, give it a name and save it to your library. The full designer is in Advanced.
- Make your own in Basic: pick a shape, then size, thickness and colour, with a live preview.

### Screen
- Going back to your old resolution now restores the exact refresh rate too, not the highest one.
- When NVIDIA refuses a custom resolution, Vizor shows the reason and lets you try another refresh rate. It never retries on its own.
- Colour vision: presets for deuteranopia, protanopia and tritanopia, plus Enemy visibility. Off by default; colours go back when Vizor closes.
- The in-game overlay now uses your theme's colours. Classic brings back the old look.

### Your PC
- Optimize my PC: one button on the Dashboard shows a plan first, changes only what you tick, and undoes everything with one click. Start-up apps are listed but never ticked for you.
- Never touch: programs you add are never suggested by Optimize and never closed by boost.
- Graphics driver check: see your NVIDIA driver and whether a newer one exists, with a link to NVIDIA's page. Vizor never installs anything.
- Start options: start hidden in the tray or with the window open, and optionally wait 15–60 seconds after you sign in to Windows.
- If the old Game Control Center or its admin task is still on your PC, Vizor offers to remove it. Your settings stay.

### Settings and safety
- Back up my settings: save everything to one file and restore it on another PC. Restore shows what will change first, checks every file before writing, and saves your current settings first.
- Automatic backups: weekly by default, game history included, keeping the last 5.
- Vizor now finishes writing each file to disk before replacing the old one, so a crash or power cut can no longer leave a file empty.
- Notifications: turn each kind on or off in Settings. Clicking a notification now opens the page it is about.
- All keyboard shortcuts: one list in Settings shows every Vizor hotkey and warns when another program already uses it.
- The anti-cheat block-list warning now only appears when one of your games needs it, and tells you exactly which Windows setting to change.

### Data folder
- Vizor now keeps its data in %APPDATA%\vizor. If you used Game Control Center, your data is copied there once from %APPDATA%\game-control-center, and every file is checked. The old folder is kept. If the copy fails, nothing is deleted and Vizor keeps using the old folder; the Doctor page says why.
- If you use the admin helper, set it up again once in Settings › Admin helper so it uses the new folder. Vizor tells you when this is needed.
- The voice command wake phrase "hey gcc" is now "hey vizor".

## 2.4.36 - 2026-12-06

Game Control Center is now **Vizor**: the Game Control Center tools in a redesigned Windows 11 app,
with Warm Stone as the default theme and the Visor V icon.

### New look
- Basic, Advanced and Debug detail levels. Basic shows what you need to get going; Advanced adds tuning and history; Debug adds logs and raw values.
- Grouped navigation (or a narrow rail), a header search for settings, pages and games (Ctrl+K), and a setup wizard for new installs.
- Every page redesigned with clearer English and Turkish text.
- Themes, font, size and style from Vizor, with two contrast variants for the dark themes. Existing profiles keep their saved theme.

### Games and boost
- Games are simple rows that expand: boost right away, pick Safe or Competitive, or choose your own tweaks. A closed game explains why Boost is not available.
- Quick test: boost off and on in parts of one session, with a one-sentence verdict.
- Read-only setup checks: refresh rate, RAM speed, memory integrity and games on a hard disk.

### Screen
- Resolution list with stretched sizes and NVIDIA custom resolutions.
- Eye protection, picture filters, looks with previews, and profiles.

### Sound
- Voice changer and text-to-speech, including Turkish voices (Microsoft Tolga) and a voice language choice.
- The microphone restarts a stream that stops delivering sound, for example after a headset dongle is reconnected.

### Fixes and devices
- The admin helper starts reliably on a busy PC.
- More Compx wireless mice show their battery.
- The overlay and the taskbar bar no longer show "Could not read the language setting".

### Upgrading from Game Control Center
- Vizor installs as a separate app next to Game Control Center and keeps using your existing settings. After upgrading, use Settings › Admin helper › Set up admin helper to register the renamed helper task.
