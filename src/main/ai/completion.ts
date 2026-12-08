import { generateText } from 'ai'
import { getSettings } from '../settings.ts'
import type { Tab } from '../../types/tab.type.ts'
import { buildCompletionPrompt, type AiCompletionMetadata } from './prompt-builder.ts'
import { createAiModel, isAiSdkProvider } from './providers.ts'

export interface AiCompletionResult {
  completion: string | null
  error: string | null
}

export class AiCompletionService {
  public async getCompletions(completionMetadata: AiCompletionMetadata, tab: Tab): Promise<AiCompletionResult> {
    const settings = getSettings()
    const context = completionMetadata.completionMetadata

    if (!isAiSdkProvider(settings.aiProvider)) {
      return {
        completion: null,
        error: 'Unsupported AI provider.',
      }
    }

    try {
      const model = createAiModel({
        provider: settings.aiProvider,
        modelId: settings.aiModelId,
        apiKey: settings.aiApiKey,
        baseUrl: settings.aiBaseUrl,
      })

      const prompt = buildCompletionPrompt(context, tab, settings)
      console.log('Generated Prompt:', prompt)

      const { text } = await generateText({
        model,
        prompt,
        maxOutputTokens: 1024,
      })

      return {
        completion: text,
        error: null,
      }
    } catch (error) {
      console.log(`Error fetching ${settings.aiProvider} completions:`, error)
      return {
        completion: null,
        error: (error as Error).message,
      }
    }
  }
}
