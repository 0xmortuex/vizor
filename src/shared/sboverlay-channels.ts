/**
 * Channel names between the soundboard overlay window's own preload and the main process. Kept apart from
 * sboverlay.ts so the sandboxed preload bundles no zod (a sandboxed preload may only require('electron')).
 */
export const SBO_WINDOW_PICK = 'sboverlay-window:pick'
export const SBO_VIEW_EVENT = 'sboverlay:view'
