/** English texts of the "micdoc" area: a microphone Windows will not open for apps, the voice changer's loop guard and "Restart Windows audio" (src/main/micdoc, pages/micdoc). */
import type { AreaCatalog } from '../types'

export const micdoc = {
  // the voice changer's loop guard
  loop: 'The voice changer did not start: the microphone "{input}" is the recording end of "{output}", the cable the voice changer plays into. Your changed voice would go round in a loop. Choose your real microphone (your headset or USB mic) under Devices, then start again.',
  loopHint: 'This is the recording end of the cable the voice changer plays into. Choose your real microphone.',
  loopGroup: 'Would make a loop (the cable the voice changer plays into)',

  // a PortAudio open failure in plain words (the raw text is in the log and the Debug view)
  'open.input': 'Windows refused to open the microphone "{input}" for Vizor. Other apps are usually refused too: this is a problem in Windows audio for that microphone, not a Vizor setting. See the notice at the top of the Audio page for what was found and what to do.',
  'open.output': 'Windows refused to open "{output}" for sound output. Check that it is plugged in and turned on in Windows\' sound settings, then start again.',
  'open.both': 'Windows refused to open the microphone "{input}" together with "{output}". Choose both again under Devices, or restart Windows audio from the notice at the top of the Audio page, then start again.',
  'open.unknownMic': 'the chosen microphone',
  'open.unknownOutput': 'the chosen output',

  // what the endpoint check found
  'verdict.title': 'Windows can\'t open {device} for apps',
  'verdict.effects': 'Usually an audio effect plugin on it is broken (found: {found}).',
  'verdict.todoEffects': 'Open this mic\'s sound settings and turn Audio enhancements off for it. If that does not help, restart Windows audio.',
  'verdict.todoEffectsOff': 'Audio enhancements are already off for this mic. Restart Windows audio; if it still fails, update or remove the effect software named above.',
  'verdict.noEffects': 'No audio effect plugin was found on it.',
  'verdict.todoRestart': 'Restart Windows audio. If it still fails, unplug the mic and plug it in again.',
  'verdict.silentTitle': 'No sound from {device}',
  'verdict.silent': 'Vizor opens the microphone but receives only silence. A wireless headset that is turned off or asleep still shows up in Windows but sends nothing.',
  'verdict.todoSilent': 'Turn the headset on and check that it is not muted. Vizor picks the sound up again by itself. If it is on and still silent, restart Windows audio.',
  'verdict.notFoundTitle': 'Windows does not list {device}',
  'verdict.notFound': 'Windows has no recording device called "{device}" right now.',
  'verdict.todoNotFound': 'Plug the mic in (or turn the headset on), then choose it again.',
  'verdict.disabledTitle': '{device} is not available in Windows',
  'verdict.disabled': 'Windows lists "{device}" as {state}.',
  'verdict.todoDisabled': 'Open the sound settings and turn the mic on (or plug it in).',
  'verdict.unreadable': 'Vizor could not read the mic\'s Windows settings: {error}',
  'state.active': 'working',
  'state.disabled': 'turned off',
  'state.notPresent': 'not present',
  'state.unplugged': 'unplugged',
  'state.unknown': 'in an unknown state',

  // restarting Windows audio
  'restart.busy': 'Windows audio is being restarted already.',
  'restart.stopFailed': 'Windows audio was not restarted: Vizor could not stop its own microphone engine or voice changer first ({message}).',
  'restart.ok': 'Windows audio was restarted.',
  'restart.partly': 'Windows audio was restarted, but not everything came back.',
  'restart.failed': 'Windows audio was not restarted.',
  'restart.step.stopVoiceFx': 'The voice changer was stopped.',
  'restart.step.stopMic': 'The microphone engine was stopped.',
  'restart.step.services': 'The Windows audio services were restarted.',
  'restart.step.servicesPartly': 'The Windows audio services were restarted; these did not start again: {names}.',
  'restart.step.servicesFailed': 'The Windows audio services were not restarted: {message}',
  'restart.step.startMic': 'The microphone engine was started again.',
  'restart.step.startMicFailed': 'The microphone engine did not start again: {message}',
  'restart.step.startVoiceFx': 'The voice changer was started again.',
  'restart.step.startVoiceFxFailed': 'The voice changer did not start again: {message}',

  'error.noMic': 'No microphone is chosen yet: choose one on the Audio page first.',
  'error.safeModeLink': 'Safe mode does not open Windows settings.',

  // the Doctor
  'doctor.title': 'Microphone and Windows audio',
  'doctor.none': 'No microphone has failed to open since Vizor started.',
  'doctor.unreadableTodo': 'Run the Doctor again. If it keeps failing, restart Windows audio.',

  // the notice and the card
  'ui.openSettings': 'Open this mic\'s sound settings',
  'ui.restart': 'Restart Windows audio',
  'ui.restarting': 'Restarting Windows audio',
  'ui.restartingTitle': 'Restarting Windows audio',
  'ui.restartingLong': 'Restarting Windows audio. Sound stops for a few seconds.',
  'ui.recheck': 'Check again',
  'ui.dismiss': 'Hide',
  'ui.cancel': 'Cancel',
  'ui.next': 'Next step:',
  'ui.checking': 'Checking the mic\'s Windows settings...',
  'ui.safeMode': 'Safe mode: this is made-up data, and nothing on this PC is restarted or opened.',
  'ui.confirmTitle': 'Restart Windows audio?',
  'ui.confirmBody': 'All sound on this PC stops for a few seconds, in every app: games, Discord, music.',
  'ui.confirmEngines': 'Vizor stops its microphone engine and voice changer first and starts them again afterwards, if they were running.',
  'ui.confirmHelper': 'This uses the admin helper. Nothing else is changed.',
  'ui.restartOk': 'Done',
  'ui.restartFailed': 'Did not work',
  'ui.steps': 'What was done',
  'ui.stepOk': 'Done:',
  'ui.stepFailed': 'Failed:',
  'ui.cardHint': 'If Windows refuses to open your mic in every app, an audio effect plugin on it is usually the cause. Turn Audio enhancements off for the mic in its sound settings, or restart Windows audio.',
  'ui.couldNotLoad': 'The microphone check could not be loaded',
  'ui.summary': '{device}: {state}, Audio enhancements {enhancements}. Effect plugins: {effects}.',
  'ui.enhOn': 'on',
  'ui.enhOff': 'off',
  'ui.raw': 'What was read',
  'ui.rawSource': 'Seen by',
  'ui.rawError': 'Engine error',
  'ui.rawDevice': 'Device',
  'ui.rawEndpoint': 'Endpoint',
  'ui.rawEffects': 'Effects on it',
  'ui.rawInstalled': 'Installed APOs',
  'ui.rawNone': 'none',

  // search
  'search.title': 'Microphone and Windows audio',
  'search.kw': 'mic not working, microphone not working, windows audio, restart audio, audio service, audio enhancements, voice clarity, sonar, apo, wdm-ks, -9996, -9999',
  'search.openSettings': 'Open Windows sound settings'
} as const satisfies AreaCatalog
