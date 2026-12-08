export type AiSdkProviderId = 'openai' | 'anthropic' | 'google' | 'openai-compatible'

export type AiProviderId = AiSdkProviderId | 'copilot'

export interface AiProviderCredentials {
  apiKey?: string | null
  modelId?: string | null
  baseUrl?: string | null
}

export type AiProviderConfigs = Partial<Record<AiSdkProviderId, AiProviderCredentials>>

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
