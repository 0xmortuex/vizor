/** English texts of the "vexlink" area: Settings › Vex link ("Tell Vex what I'm playing"), its file and its errors. */
import type { AreaCatalog } from '../types'

export const vexlink = {
  title: 'Vex link',
  toggle: "Tell Vex what I'm playing",
  desc: 'While Vizor sees one of your games running, Vex turns on its Game mode. While OBS streams, Vex turns on its Streamer mode. Vex puts both back when they end. Vizor only writes a small file that Vex reads; Vex has to have its own "Vizor link" setting on.',
  safeMode: 'Safe mode: the file is not written, so Vex on this PC does not react to this test run. What would be written is shown below.',
  off: 'Off: Vex is told nothing.',
  starting: 'Starting…',
  nothing: 'Vex is told: no game is running.',
  game: 'Vex is told: {game} is running.',
  streaming: 'OBS is streaming: Vex turns on its Streamer mode.',
  recording: 'OBS is recording.',
  scene: 'Scene: {name}',
  writtenAt: 'Last written at {time}.',
  wouldWriteAt: 'Last looked at {time} (not written in safe mode).',
  notSeen: 'Vizor keeps its data in another folder, so Vex does not see this file. Vex reads only {path}.',
  errorTitle: 'The file for Vex could not be written',
  loadError: 'The Vex link setting could not be read. It stays off until this is fixed.',
  reset: 'Keep a copy and start fresh',
  resetRun: 'Reset the Vex link setting',
  resetDone: 'The Vex link setting was reset. The old file was kept.',
  save: 'Save the Vex link',
  'debug.file': 'Written to',
  'debug.vexReads': 'Vex reads',
  'debug.content': 'Last file',

  'err.write': 'Could not write {path}: {error}',
  'err.input': 'What Vizor would tell Vex does not fit the Vex file format ({problem}).',
  'err.clipsDir': 'The clips folder must be a full path.',
  'err.tooBig': 'The file would be {bytes} bytes, more than the {max} bytes Vex reads.',

  'files.label': 'Settings › Vex link (the switch)',
  'files.bridgeLabel': 'Vex link file (what Vizor tells Vex right now)',
  'files.on': 'On',
  'files.off': 'Off',
  'files.game': 'Game: {game}',
  'files.noGame': 'No game running',

  'search.title': "Tell Vex what I'm playing",
  'search.kw': 'vex, browser, game mode, streamer mode, streaming, link, bridge, tell vex, vizor link'
} as const satisfies AreaCatalog
