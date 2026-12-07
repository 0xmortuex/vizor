/**
 * Channel names between the quick panel window's own preload and the main process. Kept apart from
 * quickpanel.ts so the sandboxed preload bundles no zod (a sandboxed preload may only require('electron')).
 */
export const QP_WINDOW_ACTIVATE = 'quickpanel-window:activate'
export const QP_WINDOW_CLOSE = 'quickpanel-window:close'
export const QP_VIEW_EVENT = 'quickpanel:view'
