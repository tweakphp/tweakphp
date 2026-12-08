import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchProviderModels } from './models'

describe('models', () => {
  const originalFetch = globalThis.fetch
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    globalThis.fetch = mockFetch as any
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('returns error for unsupported provider', async () => {
    const result = await fetchProviderModels({
      provider: 'openrouter' as any,
      apiKey: 'test',
    })

    expect(result.models).toEqual([])
    expect(result.error).toBe('Unsupported AI provider.')
  })

  it('returns error if API key is missing for OpenAI', async () => {
    const result = await fetchProviderModels({
      provider: 'openai',
      apiKey: '',
    })

    expect(result.models).toEqual([])
    expect(result.error).toBe('API key is not set for OpenAI.')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('fetches and filters OpenAI models', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }, { id: 'gpt-4.1-mini' }],
      }),
    })

    const result = await fetchProviderModels({
      provider: 'openai',
      apiKey: 'sk-test',
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.openai.com/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer sk-test',
        }),
      })
    )
    expect(result.error).toBeNull()
    expect(result.models).toEqual([
      { id: 'gpt-4.1-mini', name: 'gpt-4.1-mini' },
      { id: 'gpt-4o-mini', name: 'gpt-4o-mini' },
    ])
  })

  it('fetches Anthropic models with required headers', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ id: 'claude-3-5-haiku-latest', display_name: 'Claude 3.5 Haiku' }],
      }),
    })

    const result = await fetchProviderModels({
      provider: 'anthropic',
      apiKey: 'sk-ant-test',
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models?limit=100',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'sk-ant-test',
          'anthropic-version': '2023-06-01',
        }),
      })
    )
    expect(result.error).toBeNull()
    expect(result.models).toEqual([
      { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku (claude-3-5-haiku-latest)' },
    ])
  })

  it('fetches Google Gemini models and strips models/ prefix', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        models: [
          {
            name: 'models/gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-flash-preview-tts',
            displayName: 'Gemini 2.5 Flash Preview TTS',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-computer-use-preview-10-2025',
            displayName: 'Gemini 2.5 Computer Use Preview 10-2025',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/deep-research-preview-04-2026',
            displayName: 'Deep Research Preview',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/antigravity-preview-latest',
            displayName: 'Antigravity Agent Preview Latest',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-flash-image',
            displayName: 'Gemini 2.5 Flash Image',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/text-embedding-004',
            displayName: 'Embedding',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      }),
    })

    const result = await fetchProviderModels({
      provider: 'google',
      apiKey: 'AIza-test',
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-goog-api-key': 'AIza-test',
        }),
      })
    )
    expect(result.error).toBeNull()
    expect(result.models).toEqual([{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (gemini-2.5-flash)' }])
  })

  it('fetches OpenAI-compatible models without requiring an API key', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ id: 'qwen2.5-coder:7b' }],
      }),
    })

    const result = await fetchProviderModels({
      provider: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1/',
      apiKey: '',
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:11434/v1/models',
      expect.objectContaining({
        method: 'GET',
      })
    )
    expect(result.error).toBeNull()
    expect(result.models).toEqual([{ id: 'qwen2.5-coder:7b', name: 'qwen2.5-coder:7b' }])
  })

  it('returns error when HTTP response is not ok', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () => 'Invalid API key',
    })

    const result = await fetchProviderModels({
      provider: 'openai',
      apiKey: 'bad-key',
    })

    expect(result.models).toEqual([])
    expect(result.error).toContain('HTTP 401 (Unauthorized): Invalid API key')
  })

  it('extracts message from JSON error responses', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({
          error: {
            message: 'Incorrect API key provided.',
            type: 'invalid_request_error',
          },
        }),
    })

    const result = await fetchProviderModels({
      provider: 'openai',
      apiKey: 'bad-key',
    })

    expect(result.models).toEqual([])
    expect(result.error).toBe('HTTP 401 (Unauthorized): Incorrect API key provided.')
  })
})
