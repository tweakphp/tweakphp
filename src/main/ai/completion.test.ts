import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AiCompletionService, cleanCompletionText } from './completion'
import { generateText } from 'ai'
import { getSettings } from '../settings'
import { createAiModel } from './providers'

vi.mock('ai', () => ({
  generateText: vi.fn(),
}))

vi.mock('../settings', () => ({
  getSettings: vi.fn(),
  settingsDir: '/tmp',
}))

vi.mock('./providers', async importOriginal => {
  const actual = await importOriginal<typeof import('./providers')>()
  return {
    ...actual,
    createAiModel: vi.fn(),
  }
})

describe('AiCompletionService', () => {
  let consoleErrorSpy: any

  const sampleContext = {
    completionMetadata: {
      language: 'php',
      textBeforeCursor: 'echo 1;',
      textAfterCursor: 'echo 2;',
      cursorPosition: { lineNumber: 1, column: 8 },
    },
  }

  const sampleTab = { info: { name: 'Laravel', version: '10', php_version: '8.2' } } as any

  beforeEach(() => {
    vi.clearAllMocks()
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleErrorSpy.mockRestore()
  })

  it('strips markdown fences from completion output', () => {
    expect(cleanCompletionText('```php\nreturn User::all();\n```')).toBe('return User::all();')
    expect(cleanCompletionText('User::all();')).toBe('User::all();')
  })

  it('returns error if provider is unsupported', async () => {
    vi.mocked(getSettings).mockReturnValue({
      aiApiKey: 'test-key',
      aiProvider: 'unsupported',
    } as any)

    const service = new AiCompletionService()
    const result = await service.getCompletions(sampleContext, sampleTab)

    expect(result.completion).toBeNull()
    expect(result.error).toBe('Unsupported AI provider.')
  })

  it('returns error if model ID or API key validation fails', async () => {
    vi.mocked(getSettings).mockReturnValue({
      aiApiKey: 'test-key',
      aiProvider: 'openai',
      aiModelId: '',
    } as any)
    vi.mocked(createAiModel).mockImplementation(() => {
      throw new Error('AI model ID is not set for OpenAI.')
    })

    const service = new AiCompletionService()
    const result = await service.getCompletions(sampleContext, sampleTab)

    expect(result.completion).toBeNull()
    expect(result.error).toBe('AI model ID is not set for OpenAI.')
  })

  it('calls generateText via AI SDK and returns completion text', async () => {
    const fakeModel = { modelId: 'gpt-4o-mini' } as any
    vi.mocked(getSettings).mockReturnValue({
      aiApiKey: 'test-key',
      aiProvider: 'openai',
      aiModelId: 'gpt-4o-mini',
      aiBaseUrl: null,
    } as any)
    vi.mocked(createAiModel).mockReturnValue(fakeModel)
    vi.mocked(generateText).mockResolvedValue({ text: '```php\ncompleted code\n```' } as any)

    const service = new AiCompletionService()
    const result = await service.getCompletions(sampleContext, sampleTab)

    expect(createAiModel).toHaveBeenCalledWith({
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKey: 'test-key',
      baseUrl: null,
    })
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: fakeModel,
        maxOutputTokens: 1024,
        prompt: expect.stringContaining('echo 1;<cursor>echo 2;'),
        abortSignal: expect.any(AbortSignal),
      })
    )
    expect(result).toEqual({
      completion: 'completed code',
      error: null,
    })
  })

  it('aborts an in-flight completion when a newer request starts', async () => {
    vi.mocked(getSettings).mockReturnValue({
      aiApiKey: 'test-key',
      aiProvider: 'openai',
      aiModelId: 'gpt-4o-mini',
    } as any)
    vi.mocked(createAiModel).mockReturnValue({} as any)

    let firstReject!: (err: Error) => void
    let firstSignal!: AbortSignal
    vi.mocked(generateText)
      .mockImplementationOnce((opts: any) => {
        firstSignal = opts.abortSignal
        return new Promise((_resolve, reject) => {
          firstReject = reject
        })
      })
      .mockResolvedValueOnce({ text: 'second result' } as any)

    const service = new AiCompletionService()
    const firstPromise = service.getCompletions(sampleContext, sampleTab)
    const secondPromise = service.getCompletions(sampleContext, sampleTab)

    expect(firstSignal.aborted).toBe(true)
    firstReject(new Error('Aborted'))

    await expect(firstPromise).resolves.toEqual({ completion: null, error: null })
    await expect(secondPromise).resolves.toEqual({ completion: 'second result', error: null })
  })

  it('returns error when generateText throws', async () => {
    vi.mocked(getSettings).mockReturnValue({
      aiApiKey: 'test-key',
      aiProvider: 'anthropic',
      aiModelId: 'claude-3-5-haiku-latest',
    } as any)
    vi.mocked(createAiModel).mockReturnValue({} as any)
    vi.mocked(generateText).mockRejectedValue(new Error('Anthropic API error: 401'))

    const service = new AiCompletionService()
    const result = await service.getCompletions(sampleContext, sampleTab)

    expect(result.completion).toBeNull()
    expect(result.error).toContain('Anthropic API error: 401')
  })
})
