import { ipcMain } from 'electron'
import type { FetchAiModelsRequest } from '../../types/ai/provider.type.ts'
import type { Tab } from '../../types/tab.type.ts'
import { AiCompletionService } from './completion.ts'
import { fetchProviderModels } from './models.ts'
import type { AiCompletionMetadata } from './prompt-builder.ts'

const aiService = new AiCompletionService()

export function initAiIpc(): void {
  ipcMain.handle('ai:get-completion', async (_event, { context, tab }: { context: AiCompletionMetadata; tab: Tab }) => {
    try {
      return await aiService.getCompletions(context, tab)
    } catch (error: any) {
      return { completion: null, error: error.message }
    }
  })

  ipcMain.handle('ai:fetch-models', async (_event, request: FetchAiModelsRequest) => {
    try {
      return await fetchProviderModels(request)
    } catch (error: any) {
      return { models: [], error: error.message }
    }
  })
}
