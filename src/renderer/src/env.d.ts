import type { LangStudioApi } from '../../shared/api'

declare global {
  interface Window {
    langStudio: LangStudioApi
  }
}

export {}
