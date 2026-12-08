import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  LocalClient,
  getWslDetails,
  translateWindowsToWslPath,
  getWslPhpExecutable,
  getPHPVersion,
  getLocalPharClient,
  resolveWslDistro,
  getWslDistros,
} from './local'
import { exec, execFile, execFileSync, execSync, spawn } from 'child_process'
import { EventEmitter } from 'events'
import { app } from 'electron'

// Mock child_process
vi.mock('child_process', () => ({
  exec: vi.fn(),
  execSync: vi.fn(),
  execFile: vi.fn(),
  execFileSync: vi.fn(),
  spawn: vi.fn(),
}))

// Mock electron
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
  },
}))

// Mock settings
const mockSettings = vi.hoisted(() => ({
  php: 'C:\\php\\php.exe',
  queryLog: false,
  outputMode: 'output',
}))

vi.mock('../settings', () => ({
  getSettings: () => mockSettings,
}))

describe('LocalClient WSL Support', () => {
  const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')!
  const setPlatform = (platform: NodeJS.Platform) => {
    Object.defineProperty(process, 'platform', { ...platformDescriptor, value: platform })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockSettings.queryLog = false
    mockSettings.outputMode = 'output'
    vi.mocked(execFileSync).mockReturnValue('8.1\n' as any)
    vi.mocked(execSync).mockReturnValue('8.1\n')
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', platformDescriptor)
  })

  describe('getWslDetails', () => {
    it('detects standard wsl.localhost path', () => {
      const details = getWslDetails('\\\\wsl.localhost\\Ubuntu\\home\\david')
      expect(details.isWsl).toBe(true)
      expect(details.distro).toBe('Ubuntu')
    })

    it('detects wsl$ UNC path', () => {
      const details = getWslDetails('\\\\wsl$\\Debian\\home\\david')
      expect(details.isWsl).toBe(true)
      expect(details.distro).toBe('Debian')
    })

    it('returns false for standard Windows paths', () => {
      const details = getWslDetails('C:\\Users\\David\\project')
      expect(details.isWsl).toBe(false)
      expect(details.distro).toBeNull()
    })

    it('returns false for Linux/macOS absolute paths', () => {
      const details = getWslDetails('/home/david/project')
      expect(details.isWsl).toBe(false)
      expect(details.distro).toBeNull()
    })

    it('handles forward slashes in UNC path', () => {
      const details = getWslDetails('//wsl.localhost/Ubuntu/home/david')
      expect(details.isWsl).toBe(true)
      expect(details.distro).toBe('Ubuntu')
    })
  })

  describe('resolveWslDistro', () => {
    it('returns clean requested distro when distros list is empty', () => {
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error('wsl not found')
      })
      expect(resolveWslDistro('Ubuntu')).toBe('Ubuntu')
    })

    it('resolves case-insensitive matches', () => {
      vi.mocked(execSync).mockReturnValue(Buffer.from('Ubuntu\r\nDebian\r\n', 'utf16le') as any)
      expect(resolveWslDistro('ubuntu')).toBe('Ubuntu')
    })

    it('resolves prefix matches when requested distro has version suffix', () => {
      vi.mocked(execSync).mockReturnValue(Buffer.from('Ubuntu\r\nDebian\r\n', 'utf16le') as any)
      expect(resolveWslDistro('Ubuntu-22.04')).toBe('Ubuntu')
    })
  })

  describe('translateWindowsToWslPath', () => {
    it('translates wsl.localhost UNC paths correctly', () => {
      const translated = translateWindowsToWslPath('\\\\wsl.localhost\\Ubuntu\\home\\david\\project', 'Ubuntu')
      expect(translated).toBe('/home/david/project')
    })

    it('translates wsl$ UNC paths correctly', () => {
      const translated = translateWindowsToWslPath('\\\\wsl$\\Ubuntu\\home\\david\\project', 'Ubuntu')
      expect(translated).toBe('/home/david/project')
    })

    it('translates Windows drive paths correctly', () => {
      const translated = translateWindowsToWslPath('C:\\Users\\David\\project', 'Ubuntu')
      expect(translated).toBe('/mnt/c/Users/David/project')
    })

    it('leaves standard Linux/macOS paths unchanged', () => {
      const translated = translateWindowsToWslPath('/home/david/project', 'Ubuntu')
      expect(translated).toBe('/home/david/project')
    })
  })

  describe('getWslPhpExecutable', () => {
    it('defaults to php if empty/undefined', () => {
      expect(getWslPhpExecutable(undefined)).toBe('php')
    })

    it('defaults to php if Windows path is provided', () => {
      expect(getWslPhpExecutable('C:\\php\\php.exe')).toBe('php')
      expect(getWslPhpExecutable('php.exe')).toBe('php')
    })

    it('keeps Linux paths', () => {
      expect(getWslPhpExecutable('/usr/bin/php')).toBe('/usr/bin/php')
      expect(getWslPhpExecutable('php8.2')).toBe('php8.2')
    })

    it('translates and adapts WSL UNC paths to the target project distro', () => {
      const path = getWslPhpExecutable('\\\\wsl.localhost\\Ubuntu\\usr\\bin\\php', 'Debian')
      expect(path).toBe('/usr/bin/php')
    })
  })

  describe('getPHPVersion', () => {
    it('returns the PHP version for non-WSL PHP', () => {
      setPlatform('win32')
      vi.mocked(execFileSync).mockReturnValue('PHP 8.2.0 (cli) (built: ...)\n' as any)
      const version = getPHPVersion({ type: 'local', php: 'C:\\php\\php.exe', path: 'C:\\project' })
      expect(version).toBe('8.2')
      expect(execFileSync).toHaveBeenCalledWith('C:\\php\\php.exe', ['-v'], expect.any(Object))
    })

    it('returns the PHP version for WSL PHP', () => {
      vi.mocked(execFileSync).mockReturnValue('PHP 8.3.0 (cli) (built: ...)\n' as any)
      const version = getPHPVersion({ type: 'local', php: 'php', path: '\\\\wsl.localhost\\Ubuntu\\project' })
      expect(version).toBe('8.3')
      expect(execFileSync).toHaveBeenCalledWith(
        'wsl',
        ['-d', 'Ubuntu', 'sh', '-c', expect.stringContaining('command -v php'), 'tweakphp', '-v'],
        expect.any(Object)
      )
    })

    it('returns the PHP version when a Windows project uses a WSL PHP path', () => {
      setPlatform('win32')
      vi.mocked(execFileSync).mockReturnValue('PHP 8.5.1 (cli) (built: ...)\n' as any)
      const version = getPHPVersion({
        type: 'local',
        php: '\\\\wsl.localhost\\Ubuntu\\home\\david\\.local\\share\\lerd\\bin\\php',
        path: 'C:\\Users\\David\\project',
      })
      expect(version).toBe('8.5')
      expect(execFileSync).toHaveBeenCalledWith(
        'wsl',
        ['-d', 'Ubuntu', '/home/david/.local/share/lerd/bin/php', '-v'],
        expect.any(Object)
      )
    })

    it('returns null on execution error', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.mocked(execFileSync).mockImplementation(() => {
        throw new Error('Command failed')
      })
      const version = getPHPVersion({ type: 'local', php: 'php', path: 'C:\\project' })
      expect(version).toBeNull()
      consoleSpy.mockRestore()
    })
  })

  describe('getLocalPharClient', () => {
    beforeEach(() => {
      delete process.env.CLIENT_PATH
      app.isPackaged = false
    })

    it('uses CLIENT_PATH env variable if set', () => {
      process.env.CLIENT_PATH = '/custom/phar/client.phar'
      const clientPath = getLocalPharClient()
      expect(clientPath).toBe('/custom/phar/client.phar')
    })

    it('uses process.resourcesPath when app is packaged', () => {
      app.isPackaged = true
      process.resourcesPath = '/packaged/resources'
      const clientPath = getLocalPharClient()
      expect(clientPath).toContain('/packaged/resources')
      app.isPackaged = false
    })
  })

  describe('LocalClient Class', () => {
    it('executes a standard Windows path command', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        'C:\\php\\php.exe',
        expect.arrayContaining(['C:\\Users\\David\\project', 'execute']),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it.each(['linux', 'darwin'] as const)('executes a standard %s path command', async platform => {
      setPlatform(platform)
      const client = new LocalClient({
        type: 'local',
        path: '/home/david/project',
        php: '/usr/bin/php',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        '/usr/bin/php',
        expect.arrayContaining(['/home/david/project', 'execute']),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('executes a WSL path command using wsl wrapper', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        [
          '-d',
          'Ubuntu',
          'sh',
          '-c',
          expect.stringContaining('command -v php'),
          'tweakphp',
          expect.any(String),
          '/home/david/project',
          'execute',
          expect.any(String),
          '--query-log=false',
        ],
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('executes a Windows project using wsl wrapper when PHP path is inside WSL', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: '\\\\wsl.localhost\\Ubuntu\\home\\david\\.local\\share\\lerd\\bin\\php',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        [
          '-d',
          'Ubuntu',
          '/home/david/.local/share/lerd/bin/php',
          expect.any(String),
          '/mnt/c/Users/David/project',
          'execute',
          expect.any(String),
          '--query-log=false',
        ],
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('enables the query log only when enabled and the output is stacked', async () => {
      mockSettings.queryLog = true
      mockSettings.outputMode = 'stacked'
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        expect.arrayContaining(['--query-log=true']),
        expect.any(Object),
        expect.any(Function)
      )

      mockSettings.outputMode = 'output'
      await client.execute('echo "hello";')
      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        expect.arrayContaining(['--query-log=false']),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('executes a command with loader option', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'TWEAKPHP_RESULT:{"status":"success"}')
        }
        return {} as any
      })

      await client.execute('echo "hello";', 'my-custom-loader')
      expect(execFile).toHaveBeenCalledWith(
        'C:\\php\\php.exe',
        expect.arrayContaining([expect.stringContaining('--loader='), expect.stringContaining('--query-log=')]),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('retrieves project info on standard Windows path', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'Laravel Framework 10.0.0')
        }
        return {} as any
      })

      const info = await client.info()
      expect(info).toBe('Laravel Framework 10.0.0')
      expect(execFile).toHaveBeenCalledWith(
        'C:\\php\\php.exe',
        expect.arrayContaining(['C:\\Users\\David\\project', 'info']),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it.each(['linux', 'darwin'] as const)('retrieves project info on standard %s path', async platform => {
      setPlatform(platform)
      const client = new LocalClient({
        type: 'local',
        path: '/home/david/project',
        php: '/usr/bin/php',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'Laravel Framework 10.0.0')
        }
        return {} as any
      })

      const info = await client.info()
      expect(info).toBe('Laravel Framework 10.0.0')
      expect(execFile).toHaveBeenCalledWith(
        '/usr/bin/php',
        expect.arrayContaining(['/home/david/project', 'info']),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('retrieves project info on WSL path', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'Laravel Framework 10.0.0')
        }
        return {} as any
      })

      const info = await client.info()
      expect(info).toBe('Laravel Framework 10.0.0')
      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        [
          '-d',
          'Ubuntu',
          'sh',
          '-c',
          expect.stringContaining('command -v php'),
          'tweakphp',
          expect.any(String),
          '/home/david/project',
          'info',
        ],
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('retrieves project info with loader option', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(null, 'Laravel Framework 10.0.0')
        }
        return {} as any
      })

      const info = await client.info('my-custom-loader')
      expect(info).toBe('Laravel Framework 10.0.0')
      expect(execFile).toHaveBeenCalledWith(
        'C:\\php\\php.exe',
        expect.arrayContaining([expect.stringContaining('--loader=')]),
        expect.any(Object),
        expect.any(Function)
      )
    })

    it('rejects the Promise when info shell execution fails', async () => {
      setPlatform('win32')
      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      vi.mocked(execFile).mockImplementation((...args: any[]) => {
        const cb = args[args.length - 1]
        if (typeof cb === 'function') {
          cb(new Error('Shell error'), null)
        }
        return {} as any
      })

      await expect(client.info()).rejects.toBe('Shell error')
    })
  })

  describe('LocalClient stop', () => {
    beforeEach(() => {
      process.env.CLIENT_PATH = '/repo/public/client-8.3.phar'
    })

    afterEach(() => {
      delete process.env.CLIENT_PATH
    })

    it('verifies the client then kills a WSL php process by pid inside the distro', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      await client.stop(4321)

      expect(execFile).toHaveBeenCalledWith(
        'wsl',
        [
          '-d',
          'Ubuntu',
          '-e',
          'sh',
          '-c',
          expect.stringContaining(`grep -q -- '--tweakphp-run=${client.executionToken}' /proc/4321/cmdline`),
        ],
        expect.objectContaining({ shell: false, timeout: 5_000 }),
        expect.any(Function)
      )
      const script = (execFile as any).mock.calls.at(-1)[1][5] as string
      expect(script).toContain('kill -TERM 4321')
    })

    it('escalates the WSL kill with SIGKILL when requested', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      await client.stop(4321, 'KILL')

      const script = (execFile as any).mock.calls.at(-1)[1][5] as string
      expect(script).toContain('kill -KILL 4321')
    })

    it('checks the command line and taskkills the tree on native Windows', async () => {
      const platformSpy = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
      try {
        const client = new LocalClient({
          type: 'local',
          path: 'C:\\Users\\David\\project',
          php: 'C:\\php\\php.exe',
        })

        await client.stop(4321)

        expect(execFile).toHaveBeenCalledWith(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', expect.stringContaining('Win32_Process')],
          expect.objectContaining({ shell: false, timeout: 5_000 }),
          expect.any(Function)
        )
        const script = (execFile as any).mock.calls.at(-1)[1][3] as string
        expect(script).toContain(`-match '--tweakphp-run=${client.executionToken}'`)
        expect(script).toContain('taskkill /PID 4321 /T /F')
      } finally {
        platformSpy.mockRestore()
      }
    })

    it('does nothing for a non-WSL local project: the registry kills the child', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '/home/david/project',
        php: '/usr/bin/php',
      })

      await client.stop(4321)

      expect(execFile).not.toHaveBeenCalled()
    })

    it('does nothing without a pid', async () => {
      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      await client.stop()

      expect(execFile).not.toHaveBeenCalled()
    })
  })

  describe('LocalClient executeStreaming WSL failure detection', () => {
    const createMockChild = () => {
      const child = new EventEmitter() as any
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      return child
    }

    it('emits wsl.php-invalid when a WSL project fails with php not found', async () => {
      const child = createMockChild()
      vi.mocked(spawn).mockReturnValue(child)

      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      const events: any[] = []
      const runPromise = client.executeStreaming('echo 1;', undefined, e => events.push(e))

      child.stderr.emit('data', Buffer.from('tweakphp: 1: exec: php: not found\n'))
      child.emit('close', 127)
      await runPromise

      expect(events).toContainEqual({
        type: 'output',
        index: 0,
        data: 'tweakphp: 1: exec: php: not found',
      })
      expect(events).toContainEqual({
        type: 'wsl.php-invalid',
        distro: 'Ubuntu',
        details: 'tweakphp: 1: exec: php: not found',
      })
    })

    it('emits wsl.php-invalid when wsl.exe reports missing distro in UTF-16LE stdout', async () => {
      const child = createMockChild()
      vi.mocked(spawn).mockReturnValue(child)

      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\MissingDistro\\home\\david\\project',
        php: 'C:\\php\\php.exe',
      })

      const events: any[] = []
      const runPromise = client.executeStreaming('echo 1;', undefined, e => events.push(e))

      const utf16Msg = Buffer.from('Error code: Wsl/Service/WSL_E_DISTRO_NOT_FOUND\r\n', 'utf16le')
      child.stdout.emit('data', utf16Msg)
      child.emit('close', 4294967295)
      await runPromise

      expect(events).toContainEqual({
        type: 'wsl.php-invalid',
        distro: 'MissingDistro',
        details: 'Error code: Wsl/Service/WSL_E_DISTRO_NOT_FOUND',
      })
    })

    it('does not emit wsl.php-invalid when PHP started and emitted TWEAKPHP_ERROR', async () => {
      const child = createMockChild()
      vi.mocked(spawn).mockReturnValue(child)

      const client = new LocalClient({
        type: 'local',
        path: '\\\\wsl.localhost\\Ubuntu\\home\\david\\project',
        php: '\\\\wsl.localhost\\Ubuntu\\usr\\bin\\php',
      })

      const events: any[] = []
      const runPromise = client.executeStreaming('invalid(', undefined, e => events.push(e))

      child.stdout.emit('data', Buffer.from('TWEAKPHP_ERROR:{"message":"syntax error"}\n'))
      child.stderr.emit('data', Buffer.from('PHP Parse error: not found'))
      child.emit('close', 255)
      await runPromise

      expect(events.some(e => e.type === 'wsl.php-invalid')).toBe(false)
    })

    it('does not emit wsl.php-invalid for non-WSL Windows projects', async () => {
      setPlatform('win32')
      const child = createMockChild()
      vi.mocked(spawn).mockReturnValue(child)

      const client = new LocalClient({
        type: 'local',
        path: 'C:\\Users\\David\\project',
        php: 'C:\\php\\php.exe',
      })

      const events: any[] = []
      const runPromise = client.executeStreaming('echo 1;', undefined, e => events.push(e))

      child.stderr.emit('data', Buffer.from("'C:\\php\\php.exe' is not recognized"))
      child.emit('close', 1)
      await runPromise

      expect(events.some(e => e.type === 'wsl.php-invalid')).toBe(false)
    })
  })
})
