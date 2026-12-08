import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createAiModel, isAiSdkProvider, normalizeBaseUrl } from './providers'

const { mockOpenAiModel, mockAnthropicModel, mockGoogleModel, mockOpenAiCompatibleModel } = vi.hoisted(() => ({
  mockOpenAiModel: vi.fn((id: string) => ({ provider: 'openai', id })),
  mockAnthropicModel: vi.fn((id: string) => ({ provider: 'anthropic', id })),
  mockGoogleModel: vi.fn((id: string) => ({ provider: 'google', id })),
  mockOpenAiCompatibleModel: vi.fn((id: string) => ({ provider: 'openai-compatible', id })),
}))

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: vi.fn(() => mockOpenAiModel),
}))

vi.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: vi.fn(() => mockAnthropicModel),
}))

vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: vi.fn(() => mockGoogleModel),
}))

vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: vi.fn(() => mockOpenAiCompatibleModel),
}))

import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

describe('providers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('identifies supported AI SDK providers', () => {
    expect(isAiSdkProvider('openai')).toBe(true)
    expect(isAiSdkProvider('anthropic')).toBe(true)
    expect(isAiSdkProvider('google')).toBe(true)
    expect(isAiSdkProvider('openai-compatible')).toBe(true)
    expect(isAiSdkProvider('copilot')).toBe(false)
    expect(isAiSdkProvider('openrouter')).toBe(false)
    expect(isAiSdkProvider(null)).toBe(false)
  })

  it('normalizes trailing slashes from base URLs', () => {
    expect(normalizeBaseUrl('  http://localhost:11434/v1/// ')).toBe('http://localhost:11434/v1')
  })

  it('throws if modelId is missing', () => {
    expect(() =>
      createAiModel({
        provider: 'openai',
        modelId: '',
        apiKey: 'sk-test',
      })
    ).toThrow('AI model ID is not set for OpenAI.')
  })

  it('throws if API key is missing for cloud providers', () => {
    expect(() =>
      createAiModel({
        provider: 'anthropic',
        modelId: 'claude-3-5-haiku-latest',
        apiKey: '',
      })
    ).toThrow('API key is not set for Anthropic.')
  })

  it('throws if base URL is missing or invalid for openai-compatible', () => {
    expect(() =>
      createAiModel({
        provider: 'openai-compatible',
        modelId: 'llama3',
        baseUrl: '',
      })
    ).toThrow('Base URL is not set for OpenAI Compatible')

    expect(() =>
      createAiModel({
        provider: 'openai-compatible',
        modelId: 'llama3',
        baseUrl: 'localhost:11434/v1',
      })
    ).toThrow('Base URL must start with http:// or https://')
  })

  it('creates models for each supported provider', () => {
    createAiModel({ provider: 'openai', modelId: 'gpt-4o-mini', apiKey: 'sk-1' })
    expect(createOpenAI).toHaveBeenCalledWith({ apiKey: 'sk-1' })
    expect(mockOpenAiModel).toHaveBeenCalledWith('gpt-4o-mini')

    createAiModel({ provider: 'anthropic', modelId: 'claude-3-5-haiku-latest', apiKey: 'sk-2' })
    expect(createAnthropic).toHaveBeenCalledWith({ apiKey: 'sk-2' })
    expect(mockAnthropicModel).toHaveBeenCalledWith('claude-3-5-haiku-latest')

    createAiModel({ provider: 'google', modelId: 'gemini-2.5-flash', apiKey: 'sk-3' })
    expect(createGoogleGenerativeAI).toHaveBeenCalledWith({ apiKey: 'sk-3' })
    expect(mockGoogleModel).toHaveBeenCalledWith('gemini-2.5-flash')

    createAiModel({
      provider: 'openai-compatible',
      modelId: 'qwen2.5-coder',
      baseUrl: 'http://localhost:11434/v1/',
    })
    expect(createOpenAICompatible).toHaveBeenCalledWith({
      name: 'openai-compatible',
      baseURL: 'http://localhost:11434/v1',
    })
    expect(mockOpenAiCompatibleModel).toHaveBeenCalledWith('qwen2.5-coder')
  })
})
