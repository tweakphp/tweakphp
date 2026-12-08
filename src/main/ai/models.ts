import type {
  AiModelInfo,
  AiSdkProviderId,
  FetchAiModelsRequest,
  FetchAiModelsResponse,
} from '../../types/ai/provider.type'
import { isAiSdkProvider, validateProviderCredentials } from './providers.ts'

const COMMON_NON_TEXT_MODEL_PATTERNS = [
  'embedding',
  'whisper',
  'tts',
  'dall-e',
  'moderation',
  'sora',
  'realtime',
  'transcribe',
  '-image',
  'image-generation',
]

const OPENAI_EXCLUDED_MODEL_PATTERNS = [...COMMON_NON_TEXT_MODEL_PATTERNS, 'babbage', 'davinci']

const GOOGLE_EXCLUDED_MODEL_PATTERNS = [
  ...COMMON_NON_TEXT_MODEL_PATTERNS,
  'imagen',
  'veo',
  'lyria',
  'audio',
  'live',
  'computer-use',
  'deep-research',
  'antigravity',
  'robotics',
  'aqa',
  'customtools',
  'nano-banana',
]

function isTextCompletionModel(id: string, excludedPatterns: readonly string[]): boolean {
  const lower = id.toLowerCase()
  return !excludedPatterns.some(pattern => lower.includes(pattern))
}

function extractErrorMessage(errorBody: string): string {
  const trimmed = errorBody.trim()
  if (!trimmed) return ''

  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: unknown }; message?: unknown }
    if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
      return parsed.error.message.trim()
    }
    if (typeof parsed?.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim()
    }
  } catch {
    // Non-JSON error body; fall back to raw text.
  }

  return trimmed
}

const MODEL_FETCH_TIMEOUT_MS = 10_000

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...headers,
    },
    signal: AbortSignal.timeout(MODEL_FETCH_TIMEOUT_MS),
  })

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '')
    const detail = extractErrorMessage(errorBody)
    const suffix = detail ? `: ${detail}` : ''
    throw new Error(`HTTP ${response.status} (${response.statusText})${suffix}`)
  }

  return (await response.json()) as T
}

const providerModelFetchers: Record<
  AiSdkProviderId,
  (credentials: { apiKey: string; baseUrl: string }) => Promise<AiModelInfo[]>
> = {
  'openai': async ({ apiKey }) => {
    const json = await fetchJson<{ data?: Array<{ id?: string }> }>('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${apiKey}`,
    })
    return (json.data ?? [])
      .filter(
        (item): item is { id: string } =>
          typeof item.id === 'string' && isTextCompletionModel(item.id, OPENAI_EXCLUDED_MODEL_PATTERNS)
      )
      .map(item => ({ id: item.id, name: item.id }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  'anthropic': async ({ apiKey }) => {
    const json = await fetchJson<{ data?: Array<{ id?: string; display_name?: string }> }>(
      'https://api.anthropic.com/v1/models?limit=100',
      {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      }
    )
    return (json.data ?? [])
      .filter((item): item is { id: string; display_name?: string } => typeof item.id === 'string')
      .map(item => ({
        id: item.id,
        name: item.display_name ? `${item.display_name} (${item.id})` : item.id,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  'google': async ({ apiKey }) => {
    const json = await fetchJson<{
      models?: Array<{
        name?: string
        displayName?: string
        supportedGenerationMethods?: string[]
      }>
    }>('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      'x-goog-api-key': apiKey,
    })

    return (json.models ?? [])
      .filter(item => {
        if (typeof item.name !== 'string') return false
        if (item.supportedGenerationMethods && !item.supportedGenerationMethods.includes('generateContent')) {
          return false
        }
        const id = item.name.replace(/^models\//, '')
        return isTextCompletionModel(id, GOOGLE_EXCLUDED_MODEL_PATTERNS)
      })
      .map(item => {
        const id = item.name!.replace(/^models\//, '')
        return {
          id,
          name: item.displayName ? `${item.displayName} (${id})` : id,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  'openai-compatible': async ({ apiKey, baseUrl }) => {
    const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
    const json = await fetchJson<{ data?: Array<{ id?: string }> }>(`${baseUrl}/models`, headers)
    return (json.data ?? [])
      .filter((item): item is { id: string } => typeof item.id === 'string')
      .map(item => ({ id: item.id, name: item.id }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },
}

export async function fetchProviderModels(request: FetchAiModelsRequest): Promise<FetchAiModelsResponse> {
  if (!isAiSdkProvider(request.provider)) {
    return {
      models: [],
      error: 'Unsupported AI provider.',
    }
  }

  try {
    const credentials = validateProviderCredentials({
      provider: request.provider,
      apiKey: request.apiKey,
      baseUrl: request.baseUrl,
    })

    const models = await providerModelFetchers[request.provider](credentials)
    return {
      models,
      error: null,
    }
  } catch (error) {
    const err = error as Error
    if (err.name === 'TimeoutError') {
      return {
        models: [],
        error: 'Request timed out while fetching models.',
      }
    }
    return {
      models: [],
      error: err.message,
    }
  }
}
