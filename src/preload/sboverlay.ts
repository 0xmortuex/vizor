/**
 * Preload of the soundboard overlay window only. It has none of the main window's channels:
 *   - window.sbOverlay: receive what to draw, send the id of a clicked pad (checked again in main);
 *   - window.vizor / window.gcc: only the language event, so the page's i18n works; invoke is refused.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EventChannel, EventMap, VizorApi } from '../shared/ipc'
import { SBO_VIEW_EVENT, SBO_WINDOW_PICK } from '../shared/sboverlay-channels'
import type { SboWindowApi, SboWindowPayload } from '../shared/sboverlay'

const api: SboWindowApi = {
  pick(soundId: string) {
    ipcRenderer.send(SBO_WINDOW_PICK, soundId)
  },
  onView(listener: (payload: SboWindowPayload) => void) {
    const wrapped = (_e: IpcRendererEvent, payload: SboWindowPayload): void => listener(payload)
    ipcRenderer.on(SBO_VIEW_EVENT, wrapped)
    return () => {
      ipcRenderer.removeListener(SBO_VIEW_EVENT, wrapped)
    }
  }
}

const vizor = {
  invoke(channel: string) {
    return Promise.reject(new Error(`IPC channel not allowed in the soundboard overlay: ${channel}`))
  },
  on<E extends EventChannel>(channel: E, listener: (payload: EventMap[E]) => void) {
    if (channel !== 'i18n:language') throw new Error(`IPC event not allowed in the soundboard overlay: ${channel}`)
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

contextBridge.exposeInMainWorld('sbOverlay', api)
contextBridge.exposeInMainWorld('vizor', vizor)
contextBridge.exposeInMainWorld('gcc', vizor)
