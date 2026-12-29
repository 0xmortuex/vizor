/** English texts of the "drift" area: tweaks Windows undid (src/main/drift, pages/drift/DriftCard.tsx). */
import type { AreaCatalog } from '../types'

export const drift = {
  // headlines (the card and the notification)
  'head.plain': { one: 'Windows undid {count} Vizor tweak', other: 'Windows undid {count} Vizor tweaks' },
  'head.withUpdate': { one: 'Windows undid {count} Vizor tweak (probably Windows Update on {day})', other: 'Windows undid {count} Vizor tweaks (probably Windows Update on {day})' },
  'auto.allDone': { one: 'Vizor re-applied {count} tweak Windows had undone', other: 'Vizor re-applied {count} tweaks Windows had undone' },
  'auto.someFailed': 'Vizor re-applied {done} tweaks Windows had undone; {failed} could not be re-applied',
  'notice.ask': 'Open Doctor in Vizor to re-apply them, or to keep them as they are.',
  'notice.lineDone': 'Re-applied: {what}',
  'notice.lineFailed': 'Not re-applied: {what} ({error})',

  // the change history
  'journal.what': 'Re-applied after Windows undid it: {what}',
  'journal.note': 'Windows had changed it to {now}.',
  'journal.oldNote': 'Windows changed it back (to {now}). Vizor re-applied it; see the newer line.',
  'journal.unknown': 'a value Vizor could not read',

  // errors
  'err.broken': 'Vizor could not read its list of tracked tweaks (drift.json): {error}',
  'err.os': 'The Windows version could not be read: {error}',
  'err.notTracked': 'Vizor no longer tracks this tweak: it was undone or changed in Vizor since.',
  'err.noApplier': 'Vizor cannot re-apply this kind of change ({source}).',
  'err.journal': 'The change history could not be written, so nothing was changed: {error}',
  'err.verify': 'It was written, but reading it back shows {now} instead of {want}.',
  'err.dnsWords': 'Vizor cannot tell which DNS servers "{after}" means. Choose the DNS again on the Network page.',
  'err.schedValue': 'Vizor cannot tell which value "{after}" is. Choose the scheduling preset again on its page.',
  'err.nvValue': 'Vizor cannot tell which setting "{after}" is. Choose it again in the game\'s NVIDIA settings.',
  'err.notRegistry': 'Only a lasting registry change can be re-applied.',

  // why a tweak cannot be checked (Debug)
  'cant.noReader': 'Vizor has no way to read this one back on this PC, so it is not checked.',
  'cant.unreadable': 'The value could not be read now.',
  'cant.language': 'The app language changed since Vizor last saw it, so the words cannot be compared. Change it in Vizor once to check it again.',
  'cant.busy': 'Busy right now (a test is switching it); checked next time.',

  // outcomes
  'outcome.reapplied': 'Re-applied',
  'outcome.already': 'Already back',
  'outcome.failed': 'Failed',

  // the choice
  'mode.ask': 'Ask me',
  'mode.auto': 'Re-apply automatically',

  // the card
  'ui.title': 'Tweaks Windows undid',
  'ui.loading': 'Loading the tracked tweaks',
  'ui.loadError': 'The list of tracked tweaks could not be read: {error}',
  'ui.reset': 'Keep a copy and start fresh',
  'ui.resetRun': 'Start a new list of tracked tweaks',
  'ui.explain': 'Vizor made these changes and they are no longer as Vizor set them. Re-apply them, or stop tracking one you changed on purpose.',
  'ui.undoneList': 'Tweaks Windows undid',
  'ui.madeBy': '{source}, set on {day}',
  'ui.values': 'Vizor set: {expected} · now: {now}',
  'ui.unreadable': 'could not be read',
  'ui.debugLine': 'journal line {id} · {target}',
  'ui.reapplyOne': 'Re-apply',
  'ui.reapplyOneAria': 'Re-apply: {what}',
  'ui.reapplyAll': { one: 'Re-apply it', other: 'Re-apply all {count}' },
  'ui.reapplyRun': 'Re-apply the tweaks',
  'ui.ignore': 'Stop tracking this one',
  'ui.ignoreAria': 'Stop tracking: {what}',
  'ui.ignoreRun': 'Stop tracking the tweak',
  'ui.ignored': 'Vizor no longer checks this tweak.',
  'ui.notYet': 'Not checked yet. Vizor checks shortly after it starts, every few hours and after a Windows update.',
  'ui.allFine': { one: 'The {count} lasting tweak Vizor made is still in place.', other: 'All {count} lasting tweaks Vizor made are still in place.' },
  'ui.nothing': 'Vizor has no lasting tweaks to watch on this PC.',
  'ui.resultAll': { one: '{count} tweak re-applied', other: '{count} tweaks re-applied' },
  'ui.resultSome': '{done} re-applied, {failed} failed',
  'ui.modeTitle': 'When Windows undoes a tweak',
  'ui.modeAskDesc': 'Vizor tells you and waits for you to choose.',
  'ui.modeAutoDesc': 'Vizor re-applies it by itself and tells you what it re-applied.',
  'ui.modeRun': 'Save the choice',
  'ui.checkedAt': 'Last checked {at}',
  'ui.schedule': 'Checked shortly after Vizor starts, every few hours and after a Windows update.',
  'ui.checkNow': 'Check now',
  'ui.checkRun': 'Check the tweaks',
  'ui.safeMode': 'Safe mode: the values are made up and nothing on this PC is read or changed.',
  'ui.okTitle': { one: '{count} tweak still in place', other: '{count} tweaks still in place' },
  'ui.ignoredTitle': { one: '{count} tweak not tracked', other: '{count} tweaks not tracked' },
  'ui.trackAgain': 'Track again',
  'ui.trackAgainAria': 'Track again: {what}',
  'ui.trackAgainRun': 'Track the tweak again',
  'ui.cantTitle': { one: '{count} tweak can\'t be checked', other: '{count} tweaks can\'t be checked' },
  'ui.cantNone': 'Every tracked tweak can be checked.',
  'ui.debugOs': 'Windows build {build}, started {boot}',
  'ui.debugUpdate': 'update seen: {previous} -> {build} ({at})',
  'ui.debugNoUpdate': 'no update seen yet',
  'ui.debugCheck': 'last check: {trigger} at {at}',

  // the data file (Doctor › data files)
  'files.label': 'Tracked tweaks',
  'files.mode': 'When Windows undoes a tweak: {mode}',
  'files.ignored': { one: '{count} not tracked', other: '{count} not tracked' },

  // search
  'search.title': 'Tweaks Windows undid',
  'search.kw': 'windows update, undid, reverted, reset, tweaks, re-apply, reapply, drift, changed back, lost settings',
  'search.modeTitle': 'When Windows undoes a tweak',
  'search.modeKw': 'automatic, re-apply automatically, ask me, windows update, reverted tweaks'
} as const satisfies AreaCatalog
