import { ref, readonly } from 'vue'
import type { AiModelInfo, FetchAiModelsRequest, FetchAiModelsResponse } from '../../types/ai/provider.type'

/**
 * Fetches and manages available models for the configured AI SDK provider via IPC.
 */
export function useAiModels() {
  const models = ref<AiModelInfo[]>([])
  const loading = ref<boolean>(false)
  const error = ref<string | null>(null)

  const fetchModels = async (request: FetchAiModelsRequest) => {
    loading.value = true
    error.value = null
    try {
      const response = (await window.ipcRenderer.invoke('ai:fetch-models', request)) as FetchAiModelsResponse
      models.value = response?.models ?? []
      error.value = response?.error ?? null
    } catch (e: any) {
      models.value = []
      error.value = e?.message || 'Unable to fetch models.'
    } finally {
      loading.value = false
    }
  }

  const clearModels = () => {
    models.value = []
    error.value = null
  }

  return {
    models: readonly(models),
    loading: readonly(loading),
    error: readonly(error),
    fetchModels,
    clearModels,
  }
}
