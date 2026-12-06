import { describe, it, expect, vi, beforeEach } from 'vitest'
import { RemoteClient } from './client.remote'
import { app } from 'electron'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import path from 'path'

// Mock electron
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
  },
}))

const mockSettings = vi.hoisted(() => ({
  queryLog: false,
  outputMode: 'output',
}))

vi.mock('../settings', () => ({
  getSettings: () => mockSettings,
}))

class TestRemoteClient extends RemoteClient {
  public mockExec = vi.fn()
  public uploadedFiles: { localPath: string; remotePath: string }[] = []
  public mockHomePath = '/home/mock_user'

  constructor(connection: any) {
    super(connection)
  }

  async remoteExec(command: string): Promise<string> {
    return this.mockExec(command)
  }

  async remoteUploadFile(localPath: string, remotePath: string): Promise<void> {
    this.uploadedFiles.push({ localPath, remotePath })
  }

  async getHomePath(): Promise<string> {
    return this.mockHomePath
  }
}

describe('RemoteClient Shared Logic', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSettings.queryLog = false
    mockSettings.outputMode = 'output'
  })

  it('uploads and verifies the versioned client before using it', async () => {
    const oldPackaged = app.isPackaged
    const oldResources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    ;(app as any).isPackaged = true
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: process.cwd() })
    try {
      const client = new TestRemoteClient({ php: '8.4', client_path: '/old.phar' })
      const hash = createHash('sha256')
        .update(readFileSync(path.join(process.cwd(), 'public/client-8.4.phar')))
        .digest('hex')
      client.mockExec.mockImplementation(async (command: string) =>
        command.includes('hash_file') && command.includes('.tmp') ? hash : ''
      )
      await (client as any).provisionStreamingClient()
      expect(client.uploadedFiles).toHaveLength(1)
      expect(client.connection.client_path).toContain(hash)
      expect(client.mockExec.mock.calls.some(([cmd]) => cmd.startsWith("'mv'"))).toBe(true)
    } finally {
      ;(app as any).isPackaged = oldPackaged
      if (oldResources) Object.defineProperty(process, 'resourcesPath', oldResources)
      else delete (process as any).resourcesPath
    }
  })

  it('does not install a client whose uploaded checksum differs', async () => {
    const oldPackaged = app.isPackaged
    const oldResources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    ;(app as any).isPackaged = true
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: process.cwd() })
    try {
      const client = new TestRemoteClient({ php: '8.4', client_path: '/old.phar' })
      client.mockExec.mockResolvedValue('incorrect')
      await expect((client as any).provisionStreamingClient()).rejects.toThrow('checksum mismatch')
      expect(client.connection.client_path).toBe('/old.phar')
      expect(client.mockExec.mock.calls.some(([cmd]) => cmd.startsWith("'mv'"))).toBe(false)
    } finally {
      ;(app as any).isPackaged = oldPackaged
      if (oldResources) Object.defineProperty(process, 'resourcesPath', oldResources)
      else delete (process as any).resourcesPath
    }
  })

  it('setup throws error if remote PHP version is < 7.4', async () => {
    const client = new TestRemoteClient({ path: '/remote/project' })
    client.mockExec.mockResolvedValueOnce('7.2\n')

    await expect(client.setup()).rejects.toThrow('PHP version must be 7.4 or higher')
  })

  it('setup uploads phar if not found on remote', async () => {
    const client = new TestRemoteClient({ path: '/remote/project' })
    client.mockExec
      .mockResolvedValueOnce('8.2.0\n') // PHP version check
      .mockResolvedValueOnce('not_found\n') // Phar check
      .mockResolvedValueOnce('') // mkdir command

    await client.setup()

    expect(client.uploadedFiles).toHaveLength(1)
    expect(client.uploadedFiles[0].remotePath).toBe('/home/mock_user/.tweakphp/client-8.2.0.phar')
    expect(client.connection.client_path).toBe('/home/mock_user/.tweakphp/client-8.2.0.phar')
    expect(client.connection.php).toBe('8.2.0')
  })

  it('setup does not upload phar if already present on remote', async () => {
    const client = new TestRemoteClient({ path: '/remote/project' })
    client.mockExec
      .mockResolvedValueOnce('8.2.0\n') // PHP version check
      .mockResolvedValueOnce('found\n') // Phar check

    await client.setup()

    expect(client.uploadedFiles).toHaveLength(0)
    expect(client.connection.client_path).toBe('/home/mock_user/.tweakphp/client-8.2.0.phar')
  })

  it('execute runs remote command with base64 encoded code', async () => {
    const client = new TestRemoteClient({
      path: '/remote/project',
      php: '8.2.0',
      client_path: '/home/mock_user/.tweakphp/client-8.2.0.phar',
    })

    client.mockExec.mockResolvedValue('output')

    const result = await client.execute('echo "test";')
    expect(result).toBe('output')
    expect(client.mockExec).toHaveBeenCalled()
    const commandSent = client.mockExec.mock.calls[0][0]
    expect(commandSent).toContain("'php' '/home/mock_user/.tweakphp/client-8.2.0.phar' '/remote/project' execute")
    expect(commandSent).toContain('--query-log=false')
  })

  it('enables the query log only when enabled and the output is stacked', async () => {
    const client = new TestRemoteClient({
      path: '/remote/project',
      php: '8.2.0',
      client_path: '/home/mock_user/.tweakphp/client-8.2.0.phar',
    })
    client.mockExec.mockResolvedValue('output')
    mockSettings.queryLog = true

    mockSettings.outputMode = 'stacked'
    await client.execute('echo "test";')

    mockSettings.outputMode = 'output'
    await client.execute('echo "test";')

    const [stackedCommand, codeCommand] = client.mockExec.mock.calls.map(call => call[0] as string)
    expect(stackedCommand).toContain('--query-log=true')
    expect(codeCommand).toContain('--query-log=false')
  })

  it('info runs remote command to retrieve project info', async () => {
    const client = new TestRemoteClient({
      path: '/remote/project',
      php: '8.2.0',
      client_path: '/home/mock_user/.tweakphp/client-8.2.0.phar',
    })

    client.mockExec.mockResolvedValue('project_info')

    const result = await client.info()
    expect(result).toBe('project_info')
    expect(client.mockExec).toHaveBeenCalled()
    const commandSent = client.mockExec.mock.calls[0][0]
    expect(commandSent).toContain("'php' '/home/mock_user/.tweakphp/client-8.2.0.phar' '/remote/project' info")
  })

  it('rejects streaming when the remote transport does not support it', async () => {
    const client = new TestRemoteClient({
      path: '/remote/project',
      php: '8.2.0',
      client_path: '/home/mock_user/.tweakphp/client-8.2.0.phar',
    })

    await expect(client.executeStreaming('echo 1;')).rejects.toThrow('Streaming is not supported by this connection')
    expect(client.mockExec).not.toHaveBeenCalled()
  })
})
