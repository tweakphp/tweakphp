import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useUpdateStore } from './update'

const mockStorage = vi.hoisted(() => ({
  get: vi.fn().mockResolvedValue(undefined),
  set: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../storage', () => ({
  storage: mockStorage,
  repositoryStorageKeys: {
    update: 'renderer.update',
  },
}))

describe('update store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
  })

  it('detects newer prerelease and stable versions correctly', () => {
    const store = useUpdateStore()

    expect(store.isUpdateAvailable('0.15.0', '0.16.0-alpha.1')).toBe(true)
    expect(store.isUpdateAvailable('0.16.0-alpha.1', '0.16.0-alpha.2')).toBe(true)
    expect(store.isUpdateAvailable('0.16.0-alpha.1', '0.16.0')).toBe(true)
    expect(store.isUpdateAvailable('0.15.0', '0.15.0-alpha.1')).toBe(false)
    expect(store.isUpdateAvailable('', '0.16.0')).toBe(false)
    expect(store.isUpdateAvailable('0.15.0', undefined)).toBe(false)
  })

  it('clears cached update metadata when switching channels', () => {
    const store = useUpdateStore()

    store.setUpdate({ version: '0.16.0-alpha.1' } as any)
    expect(store.update?.version).toBe('0.16.0-alpha.1')

    store.clearUpdate()
    expect(store.update).toBeUndefined()
    expect(mockStorage.remove).toHaveBeenCalledWith('renderer.update')
  })
})
