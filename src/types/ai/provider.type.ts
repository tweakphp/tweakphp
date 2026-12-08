export type AiSdkProviderId = 'openai' | 'anthropic' | 'google' | 'openai-compatible'

export type AiProviderId = AiSdkProviderId | 'copilot'

export interface AiModelInfo {
  id: string
  name: string
}

export interface FetchAiModelsRequest {
  provider: AiSdkProviderId
  apiKey?: string | null
  baseUrl?: string | null
}

export interface FetchAiModelsResponse {
  models: AiModelInfo[]
  error: string | null
}
