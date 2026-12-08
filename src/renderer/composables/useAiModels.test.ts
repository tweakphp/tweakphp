// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useAiModels } from './useAiModels'

describe('useAiModels', () => {
  const mockInvoke = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    ;(window as any).ipcRenderer = { invoke: mockInvoke }
  })

  it('ignores stale out-of-order responses from earlier requests', async () => {
    let resolveFirst!: (val: any) => void
    let resolveSecond!: (val: any) => void

    mockInvoke
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveSecond = resolve
          })
      )

    const { models, loading, error, fetchModels } = useAiModels()

    const first = fetchModels({ provider: 'google', apiKey: 'google-key' })
    const second = fetchModels({ provider: 'openai', apiKey: 'openai-key' })

    resolveSecond({ models: [{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }], error: null })
    await second

    expect(loading.value).toBe(false)
    expect(models.value).toEqual([{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }])

    resolveFirst({ models: [{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' }], error: 'stale error' })
    await first

    expect(models.value).toEqual([{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }])
    expect(error.value).toBeNull()
  })

  it('invalidates in-flight request when clearModels is called', async () => {
    let resolveFetch!: (val: any) => void
    mockInvoke.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve
        })
    )

    const { models, loading, fetchModels, clearModels } = useAiModels()

    const promise = fetchModels({ provider: 'openai', apiKey: 'sk-1' })
    expect(loading.value).toBe(true)

    clearModels()
    expect(loading.value).toBe(false)
    expect(models.value).toEqual([])

    resolveFetch({ models: [{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }], error: null })
    await promise

    expect(models.value).toEqual([])
  })
})
