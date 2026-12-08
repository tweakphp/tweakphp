import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModel } from 'ai'
import type { AiSdkProviderId } from '../../types/ai/provider.type'

export interface AiProviderConfig {
  id: AiSdkProviderId
  label: string
  requiresApiKey: boolean
  requiresBaseUrl: boolean
  defaultBaseUrl?: string
}

export const AI_PROVIDER_CONFIGS: Record<AiSdkProviderId, AiProviderConfig> = {
  'openai': {
    id: 'openai',
    label: 'OpenAI',
    requiresApiKey: true,
    requiresBaseUrl: false,
  },
  'anthropic': {
    id: 'anthropic',
    label: 'Anthropic',
    requiresApiKey: true,
    requiresBaseUrl: false,
  },
  'google': {
    id: 'google',
    label: 'Google Gemini',
    requiresApiKey: true,
    requiresBaseUrl: false,
  },
  'openai-compatible': {
    id: 'openai-compatible',
    label: 'OpenAI Compatible (Ollama, LM Studio, Custom)',
    requiresApiKey: false,
    requiresBaseUrl: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
  },
}

export const AI_SDK_PROVIDER_IDS = Object.keys(AI_PROVIDER_CONFIGS) as AiSdkProviderId[]

export function isAiSdkProvider(value: unknown): value is AiSdkProviderId {
  return typeof value === 'string' && value in AI_PROVIDER_CONFIGS
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

export function validateProviderCredentials(params: {
  provider: AiSdkProviderId
  apiKey?: string | null
  baseUrl?: string | null
}): { apiKey: string; baseUrl: string } {
  const config = AI_PROVIDER_CONFIGS[params.provider]
  const apiKey = (params.apiKey ?? '').trim()
  const baseUrl = normalizeBaseUrl(params.baseUrl ?? '')

  if (config.requiresApiKey && !apiKey) {
    throw new Error(`API key is not set for ${config.label}.`)
  }

  if (config.requiresBaseUrl) {
    if (!baseUrl) {
      throw new Error(`Base URL is not set for ${config.label}.`)
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new Error(`Base URL must start with http:// or https:// for ${config.label}.`)
    }
  }

  return { apiKey, baseUrl }
}

export function createAiModel(params: {
  provider: AiSdkProviderId
  modelId?: string | null
  apiKey?: string | null
  baseUrl?: string | null
}): LanguageModel {
  const modelId = (params.modelId ?? '').trim()
  const config = AI_PROVIDER_CONFIGS[params.provider]

  if (!modelId) {
    throw new Error(`AI model ID is not set for ${config.label}.`)
  }

  const { apiKey, baseUrl } = validateProviderCredentials(params)

  switch (params.provider) {
    case 'openai':
      return createOpenAI({ apiKey })(modelId)
    case 'anthropic':
      return createAnthropic({ apiKey })(modelId)
    case 'google':
      return createGoogleGenerativeAI({ apiKey })(modelId)
    case 'openai-compatible':
      return createOpenAICompatible({
        name: 'openai-compatible',
        baseURL: baseUrl,
        ...(apiKey ? { apiKey } : {}),
      })(modelId)
  }
}
