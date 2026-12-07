/**
 * Preload of the quick panel window only. It has none of the main window's channels:
 *   - window.quickPanel: receive what to draw, send the id of a clicked tile (checked again in main) or "close";
 *   - window.vizor: only the language event, so the page's i18n works; invoke is refused.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EventChannel, EventMap, VizorApi } from '../shared/ipc'
import { QP_VIEW_EVENT, QP_WINDOW_ACTIVATE, QP_WINDOW_CLOSE } from '../shared/quickpanel-channels'
import type { QpWindowApi, QpWindowPayload } from '../shared/quickpanel'

const api: QpWindowApi = {
  activate(tileId: string) {
    ipcRenderer.send(QP_WINDOW_ACTIVATE, tileId)
  },
  close() {
    ipcRenderer.send(QP_WINDOW_CLOSE)
  },
  onView(listener: (payload: QpWindowPayload) => void) {
    const wrapped = (_e: IpcRendererEvent, payload: QpWindowPayload): void => listener(payload)
    ipcRenderer.on(QP_VIEW_EVENT, wrapped)
    return () => {
      ipcRenderer.removeListener(QP_VIEW_EVENT, wrapped)
    }
  }
}

const vizor = {
  invoke(channel: string) {
    return Promise.reject(new Error(`IPC channel not allowed in the quick panel: ${channel}`))
  },
  on<E extends EventChannel>(channel: E, listener: (payload: EventMap[E]) => void) {
    if (channel !== 'i18n:language') throw new Error(`IPC event not allowed in the quick panel: ${channel}`)
    const wrapped = (_e: IpcRendererEvent, payload: EventMap[E]): void => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  },
  pathForFile() {
    return ''
  }
} as VizorApi

contextBridge.exposeInMainWorld('quickPanel', api)
contextBridge.exposeInMainWorld('vizor', vizor)
