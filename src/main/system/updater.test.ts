import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockAutoUpdater, ipcHandlers, mockWebContentsSend, mockGetSettings } = vi.hoisted(() => {
  const ipcHandlers: Record<string, Function> = {}
  const mockWebContentsSend = vi.fn()
  const mockGetSettings = vi.fn(() => ({ releaseChannel: 'default' }))
  const mockAutoUpdater = {
    autoDownload: true,
    allowPrerelease: false,
    allowDowngrade: false,
    forceDevUpdateConfig: false,
    on: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  }

  return {
    mockAutoUpdater,
    ipcHandlers,
    mockWebContentsSend,
    mockGetSettings,
  }
})

vi.mock('electron-updater', () => ({
  autoUpdater: mockAutoUpdater,
}))

vi.mock('builder-util-runtime', () => ({
  CancellationToken: class {
    cancel = vi.fn()
  },
}))

vi.mock('electron', () => ({
  ipcMain: {
    on: vi.fn((channel: string, cb: Function) => {
      ipcHandlers[channel] = cb
    }),
  },
}))

vi.mock('../main', () => ({
  window: {
    webContents: {
      send: mockWebContentsSend,
    },
  },
}))

vi.mock('../settings', () => ({
  getSettings: () => mockGetSettings(),
  normalizeReleaseChannel: (value: unknown) => (value === 'preview' ? 'preview' : 'default'),
}))

import { applyReleaseChannel, checkForUpdates, init } from './updater'

describe('updater', () => {
  const originalNodeEnv = process.env.NODE_ENV

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.NODE_ENV = 'production'
    mockGetSettings.mockReturnValue({ releaseChannel: 'default' })
    mockAutoUpdater.allowPrerelease = false
    mockAutoUpdater.allowDowngrade = false
    mockAutoUpdater.checkForUpdates.mockResolvedValue(null)
  })

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv
  })

  it('configures allowPrerelease based on releaseChannel', () => {
    expect(applyReleaseChannel('preview')).toBe('preview')
    expect(mockAutoUpdater.allowPrerelease).toBe(true)
    expect(mockAutoUpdater.allowDowngrade).toBe(false)

    expect(applyReleaseChannel('default')).toBe('default')
    expect(mockAutoUpdater.allowPrerelease).toBe(false)
    expect(mockAutoUpdater.allowDowngrade).toBe(false)
  })

  it('reads stored releaseChannel when no override is passed', () => {
    mockGetSettings.mockReturnValue({ releaseChannel: 'preview' })

    expect(applyReleaseChannel()).toBe('preview')
    expect(mockAutoUpdater.allowPrerelease).toBe(true)
  })

  it('applies release channel during init and checkForUpdates', async () => {
    mockGetSettings.mockReturnValue({ releaseChannel: 'preview' })

    await init()
    expect(mockAutoUpdater.allowPrerelease).toBe(true)
    expect(mockAutoUpdater.autoDownload).toBe(false)

    await checkForUpdates('default')
    expect(mockAutoUpdater.allowPrerelease).toBe(false)
    expect(mockWebContentsSend).toHaveBeenCalledWith('update.checking')
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('forwards optional releaseChannel from update.check IPC event', async () => {
    await init()

    ipcHandlers['update.check']({}, 'preview')
    await Promise.resolve()

    expect(mockAutoUpdater.allowPrerelease).toBe(true)
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('emits update.error when checkForUpdates fails in production', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('network down'))

    await checkForUpdates('preview')

    expect(mockWebContentsSend).toHaveBeenCalledWith('update.checking')
    expect(mockWebContentsSend).toHaveBeenCalledWith('update.error')
    errorSpy.mockRestore()
  })
})
