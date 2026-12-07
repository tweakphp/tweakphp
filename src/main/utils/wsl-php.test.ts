import { beforeEach, describe, expect, it, vi } from 'vitest'
import { execSync } from 'child_process'
import { detectWslPhpPathsInDistro } from './wsl-php'

vi.mock('child_process', () => ({
  execSync: vi.fn(),
  exec: vi.fn((command, options, callback) => {
    try {
      callback(null, vi.mocked(execSync)(command, options), '')
    } catch (error) {
      callback(error, '', '')
    }
  }),
}))

describe('wsl-php helper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('finds user-space WSL PHP shims like Lerd even when which php fails', async () => {
    vi.mocked(execSync).mockImplementation((cmd: any) => {
      if (cmd.includes('which php')) {
        throw new Error('php not found')
      }
      if (cmd.includes('--exec sh -c') && cmd.includes('lerd/bin/php')) {
        return '/home/david/.local/share/lerd/bin/php\n'
      }
      return ''
    })

    expect(await detectWslPhpPathsInDistro('Ubuntu')).toEqual(['/home/david/.local/share/lerd/bin/php'])
  })

  it('falls back to interactive shell lookup when common paths are absent', async () => {
    vi.mocked(execSync).mockImplementation((cmd: any) => {
      if (cmd.includes('which php')) {
        throw new Error('php not found')
      }
      if (cmd.includes('lerd/bin/php')) {
        return ''
      }
      if (cmd.includes('-ic')) {
        return '/custom/bin/php\n'
      }
      return ''
    })

    expect(await detectWslPhpPathsInDistro('Ubuntu')).toEqual(['/custom/bin/php'])
  })
})
