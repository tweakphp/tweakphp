import { describe, expect, it, vi } from 'vitest'
import {
  buildIntelephenseInitializationOptions,
  buildLanguageServerInitializationOptions,
  buildPhpantomInitializationOptions,
  closeWebSockets,
  getLspUnavailableReason,
  hasOpenWebSocket,
  intelephenseStoragePath,
  isWslWorkspacePath,
  stopLanguageClientSafely,
  IntelephenseInitializationOptions,
  PhpantomInitializationOptions,
} from './language-server'

describe('isWslWorkspacePath', () => {
  it.each([
    ['\\\\wsl$\\Ubuntu\\home\\user\\app', true],
    ['\\\\wsl.localhost\\Ubuntu-22.04\\home\\user\\app', true],
    ['\\\\WSL$\\Ubuntu\\app', true],
    ['//wsl$/Ubuntu/home/user/app', true],
    ['//wsl.localhost/Ubuntu/app', true],
    ['C:\\Users\\user\\app', false],
    ['C:\\projects\\wsl\\app', false],
    ['/home/user/app', false],
    ['wsl$/foo', false],
    ['\\\\otherserver\\share\\app', false],
    ['', false],
    [undefined, false],
  ])('detects WSL UNC paths (%s)', (input, expected) => {
    expect(isWslWorkspacePath(input)).toBe(expected)
  })
})

describe('getLspUnavailableReason', () => {
  it('returns null when no tab is active or when the workspace is local', () => {
    expect(getLspUnavailableReason(null)).toBeNull()
    expect(getLspUnavailableReason(undefined)).toBeNull()
    expect(getLspUnavailableReason({ path: 'C:\\projects\\app' })).toBeNull()
    expect(getLspUnavailableReason({ path: '/home/user/app' })).toBeNull()
  })

  it('explains why LSP is unavailable for remote-only and WSL workspaces', () => {
    expect(getLspUnavailableReason({})).toBe('LSP is not available for remote-only projects')
    expect(getLspUnavailableReason({ path: '' })).toBe('LSP is not available for remote-only projects')
    expect(getLspUnavailableReason({ path: '\\\\wsl.localhost\\Ubuntu\\home\\user\\app' })).toBe(
      'LSP is not available for WSL workspaces'
    )
    expect(getLspUnavailableReason({ path: '\\\\wsl$\\Ubuntu\\home\\user\\app' })).toBe(
      'LSP is not available for WSL workspaces'
    )
  })
})

describe('intelephenseStoragePath', () => {
  it('builds the storage path under the given per-user temp dir', () => {
    const tempDir = 'C:\\Users\\dev\\AppData\\Local\\Temp'
    const workspacePath = 'C:\\projects\\app'

    expect(intelephenseStoragePath(tempDir, workspacePath)).toBe(
      `${tempDir}/tweakphp-intelephense-${encodeURIComponent(workspacePath)}`
    )
  })

  it('keeps workspaces isolated from each other', () => {
    const tempDir = '/Users/dev/Library/Caches/TemporaryItems'

    expect(intelephenseStoragePath(tempDir, '/work/app-a')).not.toBe(intelephenseStoragePath(tempDir, '/work/app-b'))
  })

  it('strips trailing separators from the temp dir', () => {
    expect(intelephenseStoragePath('/tmp/', '/x')).toBe('/tmp/tweakphp-intelephense-%2Fx')
    expect(intelephenseStoragePath('C:\\Temp\\', '/x')).toBe('C:\\Temp/tweakphp-intelephense-%2Fx')
  })
})

describe('buildPhpantomInitializationOptions', () => {
  it('needs no storagePath (no disk cache) and mirrors the excluded files as gitignore patterns', () => {
    const options = buildPhpantomInitializationOptions()

    expect('storagePath' in options).toBe(false)
    expect('licenceKey' in options).toBe(false)
    expect(options.indexing.exclude).toContain('**/node_modules/**')
    expect(options.indexing.exclude).toContain('**/vendor/**/{Tests,tests}/**')
  })
})

describe('buildLanguageServerInitializationOptions', () => {
  const baseOptions = { workspacePath: '/work/app', tempDir: '/tmp' }

  it('builds intelephense options by default', () => {
    const options = buildLanguageServerInitializationOptions({
      ...baseOptions,
      languageServer: 'intelephense',
      intelephenseLicenseKey: '',
    }) as IntelephenseInitializationOptions

    expect(options.storagePath).toBe('/tmp/tweakphp-intelephense-%2Fwork%2Fapp')
    expect('indexing' in options).toBe(false)
    expect(options.licenceKey).toBeUndefined()
  })

  it('builds phpantom options when phpantom is selected', () => {
    const options = buildLanguageServerInitializationOptions({
      ...baseOptions,
      languageServer: 'phpantom',
      intelephenseLicenseKey: 'key-123',
    }) as PhpantomInitializationOptions

    expect('storagePath' in options).toBe(false)
    expect(options.indexing.exclude.length).toBeGreaterThan(0)
  })
})

describe('buildIntelephenseInitializationOptions', () => {
  const baseOptions = { workspacePath: '/work/app', tempDir: '/tmp' }

  it('points storagePath at the per-user temp dir and scopes the environment to the workspace', () => {
    const options = buildIntelephenseInitializationOptions({ ...baseOptions, licenseKey: 'key-123' })

    expect(options.storagePath).toBe('/tmp/tweakphp-intelephense-%2Fwork%2Fapp')
    expect(options.environment).toBe('/work/app')
    expect(options.clearCache).toBe(true)
    expect(options.licenceKey).toBe('key-123')
  })

  it('omits the licence key when none is configured (free version)', () => {
    const options = buildIntelephenseInitializationOptions(baseOptions)

    expect(options.licenceKey).toBeUndefined()
  })

  it('excludes VCS and vendored folders from indexing', () => {
    const options = buildIntelephenseInitializationOptions(baseOptions)

    expect(options.files.maxSize).toBe(100_000_000)
    expect(options.files.exclude).toContain('**/node_modules/**')
    expect(options.files.exclude).toContain('**/.git/**')
  })
})

describe('stopLanguageClientSafely', () => {
  it('stops a running client while an open socket exists', async () => {
    const stop = vi.fn().mockResolvedValue(undefined)
    await stopLanguageClientSafely({ isRunning: () => true, stop }, () => true)

    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('skips stopping when the client is not running (e.g. starting or startFailed)', async () => {
    const stop = vi.fn().mockRejectedValue(new Error('Client is not running'))
    await stopLanguageClientSafely({ isRunning: () => false, stop }, () => true)
    await stopLanguageClientSafely(null, () => true)

    expect(stop).not.toHaveBeenCalled()
  })

  it('skips stopping when the transport socket is already closing or closed', async () => {
    const stop = vi.fn().mockResolvedValue(undefined)
    await stopLanguageClientSafely({ isRunning: () => true, stop }, () => false)

    expect(stop).not.toHaveBeenCalled()
  })

  it('swallows errors if stop() rejects mid-shutdown', async () => {
    const stop = vi.fn().mockRejectedValue(new Error('WebSocket is already in CLOSING or CLOSED state.'))
    await expect(stopLanguageClientSafely({ isRunning: () => true, stop }, () => true)).resolves.toBeUndefined()
  })
})

describe('WebSocket lifecycle helpers', () => {
  it('detects whether any socket is open', () => {
    expect(
      hasOpenWebSocket([
        { readyState: 0, close: vi.fn() },
        { readyState: 2, close: vi.fn() },
      ])
    ).toBe(false)
    expect(hasOpenWebSocket([{ readyState: 1, close: vi.fn() }])).toBe(true)
  })

  it('closes connecting and open sockets, or only connecting sockets when requested', () => {
    const connecting = { readyState: 0, close: vi.fn() }
    const open = { readyState: 1, close: vi.fn() }
    const closing = { readyState: 2, close: vi.fn() }
    const closed = { readyState: 3, close: vi.fn() }

    closeWebSockets([connecting, open, closing, closed], { onlyConnecting: true })
    expect(connecting.close).toHaveBeenCalledTimes(1)
    expect(open.close).not.toHaveBeenCalled()
    expect(closing.close).not.toHaveBeenCalled()
    expect(closed.close).not.toHaveBeenCalled()

    closeWebSockets([connecting, open, closing, closed])
    expect(connecting.close).toHaveBeenCalledTimes(2)
    expect(open.close).toHaveBeenCalledTimes(1)
    expect(closing.close).not.toHaveBeenCalled()
    expect(closed.close).not.toHaveBeenCalled()
  })
})
