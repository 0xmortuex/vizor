# The Vex link (Vizor writes, Vex reads)

Settings › Vex link › "Tell Vex what I'm playing". While it is on, Vizor writes one small file for the
Vex browser: `%APPDATA%\vizor\vex-bridge.json` (`<data dir>\vex-bridge.json`). The contract (version 1)
is in the Vex repository, `docs/gcc-bridge.md`. Vex only reads it; its own Settings › "Vizor link" must
be on too.

Code: `src/main/vexbridge/writer.ts` (the file and when it is written), `src/main/vexbridge/service.ts`
(the switch and the once-a-second look), `src/shared/vexlink.ts` (schemas), the card
`src/renderer/src/pages/vexlink/VexLinkCard.tsx`. Tests: `tests/vexbridge-writer.test.ts`.

What is in it:

| Field | From |
| --- | --- |
| `game` | A game from Vizor's library that Vizor sees running (`controller.runningGames()`). With several, the one reported last stays while it runs. `exe` is the program name. `null` when none runs. |
| `profile` | The name of the scene that is on, left out when none is. (Game profiles have no name of their own: they are the game's.) |
| `streamer` | OBS is connected and streaming. Vex turns on its Streamer mode. |
| `capture` | OBS is connected and recording. |
| `clipsDir`, `recentClips` | Not written. The writer accepts and checks them for when Vizor has a source. |

When it is written:

- The switch is off by default: the file only matters to a person who uses Vex too, and it is a file
  another program acts on.
- While on, Vizor looks once a second at what it already holds in memory (nothing is read from the PC
  for this) and writes the file when something in it changed, at most once a second (a change inside
  that second is written when it is up). The first look always writes, so a file left by an earlier
  run never stands.
- While a game runs, or OBS streams or records, the time is refreshed every 30 s, because Vex treats a
  file older than 2 minutes as "Vizor is not running".
- Turning the switch off, or quitting Vizor, writes a last state: `game: null`, `streamer: false`,
  `capture: false`. Vex then puts its modes back at once. A crash leaves the last file, which Vex
  ignores after 2 minutes.
- Written atomically (a temp file beside it, flushed, then renamed over it), at most 64 KB, and only
  values Vex's parser accepts (lengths, no control characters).
- A failure (a write refused, a value the format does not allow) is shown on the card, logged once per
  new message, and tried again at the next look.
- Safe mode never writes the file; the card shows what would have been written.
- When Vizor's data folder is not `%APPDATA%\vizor` (`VIZOR_DATA_DIR`, or the copy from the old
  folder failed), the card says Vex does not see the file.

Data files: `vex-link.json` (the switch, VersionedStore, backed up with the settings) and
`vex-bridge.json` (live state, listed in the Doctor, never backed up: reason `live`).
