import { ref, readonly } from 'vue'
import type { AiModelInfo, FetchAiModelsRequest, FetchAiModelsResponse } from '../../types/ai/provider.type'

/**
 * Fetches and manages available models for the configured AI SDK provider via IPC.
 */
export function useAiModels() {
  const models = ref<AiModelInfo[]>([])
  const loading = ref<boolean>(false)
  const error = ref<string | null>(null)
  let latestRequestId = 0

  const fetchModels = async (request: FetchAiModelsRequest) => {
    const requestId = ++latestRequestId
    loading.value = true
    error.value = null
    try {
      const response = (await window.ipcRenderer.invoke('ai:fetch-models', request)) as FetchAiModelsResponse
      if (requestId !== latestRequestId) return
      models.value = response?.models ?? []
      error.value = response?.error ?? null
    } catch (e: any) {
      if (requestId !== latestRequestId) return
      models.value = []
      error.value = e?.message || 'Unable to fetch models.'
    } finally {
      if (requestId === latestRequestId) {
        loading.value = false
      }
    }
  }

  const clearModels = () => {
    latestRequestId++
    models.value = []
    error.value = null
    loading.value = false
  }

  return {
    models: readonly(models),
    loading: readonly(loading),
    error: readonly(error),
    fetchModels,
    clearModels,
  }
}
