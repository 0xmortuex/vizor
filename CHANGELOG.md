# Changelog

Every release has one `## <version> - <date>` entry, newest first. The app shows the entry of the
version it runs once on the Dashboard ("What's new") and all entries in Settings › Updates.
CHANGELOG.tr.md has the same entries in Turkish; the app shows the file of its language. The entry of the
next version may be written before the version in package.json is raised; it gets its date at release.

## 2.4.37

Eight new features, and Vizor can now update itself.

### Updates
- Vizor looks for a new version when it starts and downloads it in the background. Nothing is installed until you click Restart to install. You can turn automatic checking off in Settings › Updates.
- After an update, the Dashboard shows what's new in that version once. See all changes lists every version.
- Release notes are now in Turkish too.

### Games
- When I play this game: on the Games page, pick a resolution, picture look, eye protection, crosshair and boost for each game. Vizor switches them on when the game starts and puts everything back when it closes, even after a crash. In Advanced you can add a microphone preset.
- Last game recap: when a game closes, the Dashboard shows play time, average FPS, 1% low and ping. If boost was on, it also tells you whether boost actually helped compared with your recent games without it.

### Network
- Fix my connection: tell Vizor what isn't working (Discord, Roblox, a game or everything). It checks your internet, DNS and the servers involved, finds the likely cause and offers one fix, then tests again. Nothing changes until you press the fix button.

### Sound
- Voice presets in the voice changer: Natural, Robot, Radio, Deep, Chipmunk and Echo / Cave. Preview each one in your headphones; the preview is never sent to your call.
- Soundboard overlay in game: hold a key (Ctrl+Shift+S by default, off until you switch it on) to show your soundboard pads over the game, then click a pad or press its number. Works in borderless and windowed games, not in exclusive fullscreen.
- Audio device disconnects: Vizor counts how often your USB headset or another audio device drops out. If it happens more than twice a day, it offers to turn off USB power saving for that device. You can undo it in Doctor › History.

### Crosshair
- Share codes: paste a crosshair code from a friend, check the preview, give it a name and save it to your library. The designer is now in Advanced; in Basic you pick from your saved crosshairs.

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
