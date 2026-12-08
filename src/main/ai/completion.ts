import { generateText } from 'ai'
import { getSettings } from '../settings.ts'
import type { Tab } from '../../types/tab.type.ts'
import { buildCompletionPrompt, type AiCompletionMetadata } from './prompt-builder.ts'
import { createAiModel, isAiSdkProvider } from './providers.ts'

export interface AiCompletionResult {
  completion: string | null
  error: string | null
}

const COMPLETION_TIMEOUT_MS = 15_000

export function cleanCompletionText(text: string): string {
  const fencedMatch = text.match(/^```(?:php)?\r?\n([\s\S]*?)\r?\n?```$/i)
  if (fencedMatch) {
    return fencedMatch[1]
  }
  return text
}

export class AiCompletionService {
  private activeController: AbortController | null = null

  public async getCompletions(completionMetadata: AiCompletionMetadata, tab: Tab): Promise<AiCompletionResult> {
    const settings = getSettings()
    const context = completionMetadata.completionMetadata

    if (!isAiSdkProvider(settings.aiProvider)) {
      return {
        completion: null,
        error: 'Unsupported AI provider.',
      }
    }

    let model
    try {
      model = createAiModel({
        provider: settings.aiProvider,
        modelId: settings.aiModelId,
        apiKey: settings.aiApiKey,
        baseUrl: settings.aiBaseUrl,
      })
    } catch (error) {
      return {
        completion: null,
        error: (error as Error).message,
      }
    }

    this.activeController?.abort()
    const controller = new AbortController()
    this.activeController = controller

    const prompt = buildCompletionPrompt(context, tab, settings)

    try {
      const { text } = await generateText({
        model,
        prompt,
        maxOutputTokens: 1024,
        abortSignal: AbortSignal.any([controller.signal, AbortSignal.timeout(COMPLETION_TIMEOUT_MS)]),
      })

      return {
        completion: cleanCompletionText(text),
        error: null,
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return {
          completion: null,
          error: null,
        }
      }

      const err = error as Error
      if (err.name === 'TimeoutError') {
        return {
          completion: null,
          error: 'AI completion request timed out.',
        }
      }

      console.error(`Error fetching ${settings.aiProvider} completions:`, err)
      return {
        completion: null,
        error: err.message,
      }
    } finally {
      if (this.activeController === controller) {
        this.activeController = null
      }
    }
  }
}
