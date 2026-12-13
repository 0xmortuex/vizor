/** English texts of the "pivotlook" area: winter themes, snow in the main window and Settings › About (inspired by Pivot). */
import type { AreaCatalog } from '../types'

export const pivotlook = {
  'snow.title': 'Snow',
  'snow.desc': 'Snow falls inside the Vizor window only, never over a game. It stops while Vizor is minimized or in the tray and while a game is running.',
  'snow.autoOn': 'Auto: light snow, because a winter theme is chosen.',
  'snow.autoOff': 'Auto: snow falls only with a winter theme.',
  'snow.pausedMotion': 'Paused: Windows has animation effects turned off.',
  'snow.pausedGame': 'Paused while a game is running.',
  'snow.noCanvas': 'The window could not draw the snow (no 2D canvas).',
  'snow.auto': 'Auto',
  'snow.off': 'Off',
  'snow.light': 'Light',
  'snow.medium': 'Medium',
  'snow.heavy': 'Heavy',
  'winter.title': 'Winter themes',
  'winter.desc': 'Light snow falls with these themes unless you choose otherwise under Snow.',
  'about.title': 'About',
  'about.credit': 'Some features inspired by Pivot by aligorgu10',
  'kw.snow': 'snow, snowfall, winter, christmas, falling, flakes, animation, effect',
  'kw.winter': 'winter, christmas, new year, ice, frost, snow, seasonal, theme, blue, green, red',
  'kw.about': 'about, version, credits, pivot, aligorgu10'
} as const satisfies AreaCatalog
