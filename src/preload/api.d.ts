import type { VizorApi } from '../shared/ipc'

declare global {
  interface Window {
    vizor: VizorApi
    gcc: VizorApi
  }
}

export {}
