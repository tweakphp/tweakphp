import { describe, it, expect, vi, beforeEach } from 'vitest'
import path from 'path'
import {
  detectPhpPaths,
  getSettings,
  setSettings,
  init,
  settingsPath,
  normalizeLanguageServer,
  normalizeAiProvider,
  normalizeAiProviderConfigs,
} from './settings'
import { execSync } from 'child_process'
import * as fs from 'node:fs'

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

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
  mkdirSync: vi.fn(),
  readdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  readFileSync: vi.fn(),
  renameSync: vi.fn(),
  unlinkSync: vi.fn(),
  lstatSync: vi.fn(),
}))

vi.mock('os', () => ({
  default: {
    homedir: () => '/mocked/home',
  },
  homedir: () => '/mocked/home',
}))

vi.mock('./system/platform', () => ({
  isWindows: vi.fn(),
}))

vi.mock('./lsp/index', () => ({
  init: vi.fn(),
}))

const ipcHandlers: Record<string, Function> = {}
const mockIpcOn = vi.fn().mockImplementation((event: string, callback: Function) => {
  ipcHandlers[event] = callback
})

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.13.1',
  },
  ipcMain: {
    on: (event: string, cb: Function) => mockIpcOn(event, cb),
    handle: (event: string, cb: Function) => mockIpcOn(event, cb),
  },
}))

import { isWindows } from './system/platform'

describe('Settings Management (settings.ts)', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await init()
  })

  describe('getSettings & setSettings', () => {
    it('returns default settings when settings.json does not exist', () => {
      vi.mocked(fs.existsSync).mockReturnValue(false)

      const settings = getSettings()
      expect(settings.version).toBe('0.13.1')
      expect(settings.theme).toBe('dracula')
      expect(settings.languageServer).toBe('intelephense')
      expect(settings.laravelPath).toBe('/mocked/home/.tweakphp_dev/laravel')
      expect(settings.streaming).toBe(true)
      expect(settings.queryLog).toBe(false)
      expect(settings.dockerKubectlExecutionTimeoutSeconds).toBe(60)
      expect(fs.writeFileSync).toHaveBeenCalled()
    })

    it('reads a stored languageServer setting', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(Buffer.from(JSON.stringify({ languageServer: 'phpantom' })))

      expect(getSettings().languageServer).toBe('phpantom')
    })

    it('returns merged settings when settings.json exists', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(JSON.stringify({ php: 'C:\\custom\\php.exe', theme: 'monokai', editorFontSize: 18 }))
      )

      const settings = getSettings()
      expect(settings.php).toBe('C:\\custom\\php.exe')
      expect(settings.theme).toBe('monokai')
      expect(settings.editorFontSize).toBe(18)
      expect(settings.editorWordWrap).toBe('on')
      expect(settings.editorLineNumbers).toBe('on')
      expect(settings.editorIndentGuides).toBe('on')
      expect(settings.streaming).toBe(true)
      expect(settings.queryLog).toBe(false)
      expect(settings.dockerKubectlExecutionTimeoutSeconds).toBe(60)
    })

    it('preserves a disabled streaming setting', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(Buffer.from(JSON.stringify({ streaming: false })))

      const settings = getSettings()

      expect(settings.streaming).toBe(false)
    })

    it('preserves an enabled query log setting', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(Buffer.from(JSON.stringify({ queryLog: true })))

      const settings = getSettings()

      expect(settings.queryLog).toBe(true)
    })

    it('preserves disabled line numbers and indent guides', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(JSON.stringify({ editorLineNumbers: 'off', editorIndentGuides: 'off' }))
      )

      const settings = getSettings()

      expect(settings.editorLineNumbers).toBe('off')
      expect(settings.editorIndentGuides).toBe('off')
    })

    it('defaults output display settings to the editor values when unset', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(JSON.stringify({ editorFontSize: 18, editorWordWrap: 'off', editorLineNumbers: 'off' }))
      )

      const settings = getSettings()

      expect(settings.outputFontSize).toBe(18)
      expect(settings.outputWordWrap).toBe('off')
      expect(settings.outputLineNumbers).toBe('off')
      expect(settings.outputIndentGuides).toBe('on')
    })

    it('keeps output display settings independent of the editor once set', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(
          JSON.stringify({
            editorFontSize: 18,
            editorLineNumbers: 'on',
            outputFontSize: 12,
            outputLineNumbers: 'off',
            outputIndentGuides: 'off',
          })
        )
      )

      const settings = getSettings()

      expect(settings.editorFontSize).toBe(18)
      expect(settings.editorLineNumbers).toBe('on')
      expect(settings.outputFontSize).toBe(12)
      expect(settings.outputLineNumbers).toBe('off')
      expect(settings.outputIndentGuides).toBe('off')
    })

    it('ignores stored laravelPath and re-persists settings when stored version or laravelPath differ', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(JSON.stringify({ version: '0.0.1', laravelPath: '/old/custom/laravel', theme: 'monokai' }))
      )

      const settings = getSettings()
      expect(settings.version).toBe('0.13.1')
      expect(settings.laravelPath).toBe('/mocked/home/.tweakphp_dev/laravel')
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining(`${settingsPath}.`),
        JSON.stringify(settings)
      )
      expect(fs.renameSync).toHaveBeenCalledWith(expect.stringContaining(`${settingsPath}.`), settingsPath)
    })

    it('does not re-persist settings when stored version and laravelPath already match defaults', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(
          JSON.stringify({
            version: '0.13.1',
            laravelPath: '/mocked/home/.tweakphp_dev/laravel',
            theme: 'monokai',
            dockerKubectlExecutionTimeoutSeconds: 60,
          })
        )
      )

      const settings = getSettings()
      expect(settings.theme).toBe('monokai')
      expect(fs.writeFileSync).not.toHaveBeenCalled()
    })

    it('writes settings atomically to disk via setSettings', () => {
      const data: any = { theme: 'github' }
      setSettings(data)
      const tmpPath = `${settingsPath}.${process.pid}.tmp`
      expect(fs.writeFileSync).toHaveBeenCalledWith(tmpPath, JSON.stringify(data))
      expect(fs.renameSync).toHaveBeenCalledWith(tmpPath, settingsPath)
    })

    it('cleans up temp file if atomic rename fails in setSettings', () => {
      const tmpPath = `${settingsPath}.${process.pid}.tmp`
      vi.mocked(fs.existsSync).mockImplementation((p: any) => p === tmpPath)
      vi.mocked(fs.renameSync).mockImplementationOnce(() => {
        throw new Error('EPERM')
      })

      expect(() => setSettings({ theme: 'github' } as any)).toThrow('EPERM')
      expect(fs.unlinkSync).toHaveBeenCalledWith(tmpPath)
    })

    it.each([
      ['NUL-filled buffer', '\u0000'.repeat(128)],
      ['truncated JSON', '{"theme":'],
      ['empty file', '   '],
      ['JSON null', 'null'],
      ['JSON array', '[]'],
      ['JSON primitive', '123'],
    ])('recovers to default settings when settings.json contains %s', (_label, raw) => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(Buffer.from(raw))

      const settings = getSettings()

      expect(settings.version).toBe('0.13.1')
      expect(settings.theme).toBe('dracula')
      expect(fs.renameSync).toHaveBeenCalledWith(settingsPath, `${settingsPath}.corrupt`)
      expect(fs.writeFileSync).toHaveBeenCalledWith(`${settingsPath}.${process.pid}.tmp`, JSON.stringify(settings))
      expect(fs.renameSync).toHaveBeenCalledWith(`${settingsPath}.${process.pid}.tmp`, settingsPath)
      consoleErrorSpy.mockRestore()
    })

    it('normalizes legacy openrouter aiProvider to null and preserves aiBaseUrl', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(
          JSON.stringify({
            version: '0.13.1',
            laravelPath: path.join('/mocked/home', '.tweakphp_dev', 'laravel'),
            dockerKubectlExecutionTimeoutSeconds: 60,
            aiProvider: 'openrouter',
            aiBaseUrl: 'http://localhost:11434/v1',
          })
        )
      )

      const settings = getSettings()
      expect(settings.aiProvider).toBeNull()
      expect(settings.aiBaseUrl).toBe('http://localhost:11434/v1')
      expect(fs.writeFileSync).toHaveBeenCalled()
    })

    it('normalizes Docker and Kubernetes execution timeouts', () => {
      vi.mocked(fs.existsSync).mockReturnValue(true)
      vi.mocked(fs.readFileSync).mockReturnValue(
        Buffer.from(JSON.stringify({ dockerKubectlExecutionTimeoutSeconds: 9_999 }))
      )

      expect(getSettings().dockerKubectlExecutionTimeoutSeconds).toBe(3600)
    })
  })

  describe('normalizeAiProvider', () => {
    it('maps legacy openrouter and empty values to null', () => {
      expect(normalizeAiProvider('openrouter')).toBeNull()
      expect(normalizeAiProvider('')).toBeNull()
      expect(normalizeAiProvider(null)).toBeNull()
      expect(normalizeAiProvider(undefined)).toBeNull()
    })

    it('preserves valid provider identifiers', () => {
      expect(normalizeAiProvider('openai')).toBe('openai')
      expect(normalizeAiProvider('anthropic')).toBe('anthropic')
      expect(normalizeAiProvider('google')).toBe('google')
      expect(normalizeAiProvider('openai-compatible')).toBe('openai-compatible')
      expect(normalizeAiProvider('copilot')).toBe('copilot')
    })
  })

  describe('normalizeAiProviderConfigs', () => {
    it('seeds config for active legacy fields when aiProviderConfigs is missing', () => {
      const configs = normalizeAiProviderConfigs(undefined, {
        aiProvider: 'google',
        aiApiKey: 'AIza-123',
        aiModelId: 'gemini-2.5-flash',
        aiBaseUrl: null,
      })

      expect(configs).toEqual({
        google: {
          apiKey: 'AIza-123',
          modelId: 'gemini-2.5-flash',
          baseUrl: null,
        },
      })
    })

    it('drops unknown provider keys and preserves known ones', () => {
      const configs = normalizeAiProviderConfigs({
        openai: { apiKey: 'sk-1', modelId: 'gpt-4o-mini' },
        openrouter: { apiKey: 'sk-or-1' },
      })

      expect(configs).toEqual({
        openai: { apiKey: 'sk-1', modelId: 'gpt-4o-mini', baseUrl: null },
      })
    })
  })

  describe('normalizeLanguageServer', () => {
    it('accepts known servers', () => {
      expect(normalizeLanguageServer('intelephense')).toBe('intelephense')
      expect(normalizeLanguageServer('phpantom')).toBe('phpantom')
    })

    it('falls back to intelephense for unknown or missing values', () => {
      expect(normalizeLanguageServer(undefined)).toBe('intelephense')
      expect(normalizeLanguageServer('')).toBe('intelephense')
      expect(normalizeLanguageServer('phpactor')).toBe('intelephense')
      expect(normalizeLanguageServer(42)).toBe('intelephense')
    })
  })

  describe('settings.store IPC handler', () => {
    it('saves settings and resolves folder path to executable path if directory is passed', async () => {
      const mockEvent = {
        sender: {
          send: vi.fn(),
        },
      }
      const payload: any = {
        php: 'C:\\php-folder',
        theme: 'monokai',
      }

      vi.mocked(isWindows).mockReturnValue(true)
      vi.mocked(fs.existsSync).mockImplementation((p: any) => {
        const normalized = p.toString().replace(/\\/g, '/')
        return normalized === 'C:/php-folder' || normalized === 'C:/php-folder/php.exe'
      })
      vi.mocked(fs.lstatSync).mockReturnValue({
        isDirectory: () => true,
      } as any)

      await ipcHandlers['settings.store'](mockEvent, payload)

      expect(fs.writeFileSync).toHaveBeenCalled()
      const savedData = JSON.parse(vi.mocked(fs.writeFileSync).mock.calls[0][1] as string)
      expect(savedData.php.replace(/\\/g, '/')).toBe('C:/php-folder/php.exe')
      expect(mockEvent.sender.send).toHaveBeenCalledWith(
        'settings.php-located',
        expect.stringMatching(/C:[/\\]php-folder[/\\]php\.exe/)
      )
    })
  })

  describe('PHP Executable Path Auto-Detection', () => {
    describe('Windows platform detection', () => {
      beforeEach(() => {
        vi.mocked(isWindows).mockReturnValue(true)
      })

      it('finds PHP in system PATH using where command', async () => {
        vi.mocked(execSync).mockImplementation((cmd: any) => {
          if (cmd === 'where php') {
            return 'C:\\php\\php.exe\nC:\\custom-path\\php.exe\n'
          }
          if (cmd === 'wsl -l -q') {
            throw new Error('No WSL')
          }
          return ''
        })

        vi.mocked(fs.existsSync).mockImplementation((p: any) => {
          return p === 'C:\\php\\php.exe' || p === 'C:\\custom-path\\php.exe'
        })

        const paths = await detectPhpPaths()
        expect(paths).toContain('C:\\php\\php.exe')
        expect(paths).toContain('C:\\custom-path\\php.exe')
      })

      it('scans common Windows folders and Laragon installations', async () => {
        vi.mocked(execSync).mockImplementation((cmd: any) => {
          if (cmd === 'where php') throw new Error('not found')
          if (cmd === 'wsl -l -q') throw new Error('no wsl')
          return ''
        })

        vi.mocked(fs.existsSync).mockImplementation((p: any) => {
          const normalized = p.toString().replace(/\\/g, '/')
          const expectedPaths = [
            'C:/xampp/php/php.exe',
            '/mocked/home/AppData/Local/Herd/bin/php.exe',
            'C:/laragon/bin/php',
            'C:/laragon/bin/php/php-8.1/php.exe',
          ]
          return expectedPaths.includes(normalized)
        })

        vi.mocked(fs.readdirSync).mockImplementation((p: any) => {
          const normalized = p.toString().replace(/\\/g, '/')
          if (normalized === 'C:/laragon/bin/php') {
            return ['php-8.1'] as any
          }
          return []
        })

        const paths = await detectPhpPaths()
        const normalizedPaths = paths.map(p => p.replace(/\\/g, '/'))
        expect(normalizedPaths).toContain('C:/xampp/php/php.exe')
        expect(normalizedPaths).toContain('/mocked/home/AppData/Local/Herd/bin/php.exe')
        expect(normalizedPaths).toContain('C:/laragon/bin/php/php-8.1/php.exe')
      })

      it('queries and translates WSL distro paths to Windows UNC paths', async () => {
        vi.mocked(execSync).mockImplementation((cmd: any) => {
          if (cmd === 'where php') throw new Error('not found')
          if (cmd.startsWith('wsl -l -q')) {
            return Buffer.from('U\u0000b\u0000u\u0000n\u0000t\u0000u\u0000\n\u0000', 'utf8')
          }
          if (cmd.includes('which php')) {
            return '/usr/bin/php\n'
          }
          return ''
        })

        vi.mocked(fs.existsSync).mockReturnValue(false)

        const paths = await detectPhpPaths()
        expect(paths).toContain('\\\\wsl.localhost\\Ubuntu\\usr\\bin\\php')
      })

      it('detects user-space WSL PHP shims (such as Lerd) when which php fails', async () => {
        vi.mocked(execSync).mockImplementation((cmd: any) => {
          if (cmd === 'where php') throw new Error('not found')
          if (cmd.startsWith('wsl -l -q')) {
            return Buffer.from('U\u0000b\u0000u\u0000n\u0000t\u0000u\u0000\n\u0000', 'utf8')
          }
          if (cmd.includes('which php')) {
            throw new Error('php not found')
          }
          if (cmd.includes('lerd/bin/php')) {
            return '/home/david/.local/share/lerd/bin/php\n'
          }
          return ''
        })

        vi.mocked(fs.existsSync).mockReturnValue(false)

        const paths = await detectPhpPaths()
        expect(paths).toContain('\\\\wsl.localhost\\Ubuntu\\home\\david\\.local\\share\\lerd\\bin\\php')
      })
    })

    describe('Non-Windows platform detection (Linux/macOS)', () => {
      beforeEach(() => {
        vi.mocked(isWindows).mockReturnValue(false)
      })

      it('finds PHP in system PATH using which command', async () => {
        vi.mocked(execSync).mockImplementation((cmd: any) => {
          if (cmd === 'which -a php') {
            return '/usr/local/bin/php\n'
          }
          return ''
        })

        vi.mocked(fs.existsSync).mockImplementation((p: any) => {
          return p === '/usr/local/bin/php'
        })

        const paths = await detectPhpPaths()
        expect(paths).toContain('/usr/local/bin/php')
      })

      it('scans common Linux and macOS homebrew paths', async () => {
        vi.mocked(execSync).mockImplementation(() => {
          throw new Error('not found')
        })

        vi.mocked(fs.existsSync).mockImplementation((p: any) => {
          return p === '/usr/bin/php' || p === '/opt/homebrew/bin/php'
        })

        const paths = await detectPhpPaths()
        expect(paths).toContain('/usr/bin/php')
        expect(paths).toContain('/opt/homebrew/bin/php')
      })
    })
  })
})
