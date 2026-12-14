/** English texts of the "adshide" area: "Hide while aiming" on the Crosshair page (src/main/crosshair/ads-hide.ts). */
import type { AreaCatalog } from '../types'

export const adshide = {
  'card.title': 'Hide while aiming',
  'card.enable': 'Hide the crosshair while I aim',
  'card.enableDesc': 'While you hold a mouse button, for example to aim down sights, the crosshair disappears so it does not sit on top of the scope. Vizor only reads whether the button is down; your clicks still go to the game unchanged.',
  'card.button': 'Button',
  'card.aimButton': 'Aim button',
  'card.buttonHint': 'The button you aim with in the game.',
  'button.right': 'Right mouse button',
  'button.middle': 'Middle mouse button (wheel click)',
  'button.x1': 'Side button 4 (back)',
  'button.x2': 'Side button 5 (forward)',
  'card.mode': 'How it works',
  'card.modeLabel': 'Hide mode',
  'mode.hold': 'Hold',
  'mode.toggle': 'Toggle',
  'card.modeHold': 'Hidden while the button is held, back when you let go.',
  'card.modeToggle': 'One click hides it, the next click shows it again. For games where aiming is a toggle.',
  'card.delay': 'Delay before hiding (ms)',
  'card.delayHint': 'From 0 to 300. Wait this long after the press, so a quick click does not make the crosshair blink. 0 hides at once.',
  'card.saveAction': 'Save the hide-while-aiming settings',
  'card.watching': 'Watching the button',
  'card.idle': 'Waits until the crosshair is on screen',
  'card.off': 'Off',
  // main process
  'err.read': 'Hide while aiming stopped: the mouse button could not be read ({error}). The crosshair stays visible. Show the crosshair again to retry.',
  // search
  'search.title': 'Hide crosshair while aiming',
  'search.kw': 'ads, aim down sights, aiming, scope, zoom, right click, mouse button, hide crosshair, hold, toggle, sniper'
} as const satisfies AreaCatalog
