import { describe, it, expect, vi, beforeEach } from 'vitest'
import KubectlClient from './kubectl'

vi.mock('../utils/kubectl', () => {
  return {
    Kubectl: class {
      exec = vi.fn()
      execStream = vi.fn()
      kill = vi.fn()
      uploadFile = vi.fn()
      getContexts = vi.fn()
      getNamespaces = vi.fn()
      getPods = vi.fn()
    },
  }
})

const mockSettings = vi.hoisted(() => ({
  dockerKubectlExecutionTimeoutSeconds: 60,
  queryLog: false,
  outputMode: 'output',
}))

vi.mock('../settings', () => ({
  getSettings: () => mockSettings,
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
  },
}))

describe('KubectlClient', () => {
  let mockKubectlInstance: any

  beforeEach(() => {
    vi.clearAllMocks()
    mockSettings.queryLog = false
    mockSettings.outputMode = 'output'
    const client = new KubectlClient({ type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any)
    mockKubectlInstance = (client as any).kubectl
  })

  it('remoteExec forwards calls to kubectl.exec', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.exec.mockResolvedValue('output\n')

    const result = await client.remoteExec('echo hello')
    expect(result).toBe('output\n')
    expect(mockKubectlInstance.exec).toHaveBeenCalledWith('echo hello', conn)
  })

  it('uses execute-stream and emits structured events', async () => {
    const conn = {
      type: 'kubectl',
      path: '/app',
      namespace: 'default',
      pod: 'my-pod',
      php: '8.3',
      client_path: '/root/.tweakphp/client-8.3.phar',
    } as any
    const client = new KubectlClient(conn)
    vi.spyOn(client as any, 'provisionStreamingClient').mockResolvedValue(undefined)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.execStream.mockImplementation(async (_command: string, _connection: any, onData: any) => {
      onData('TWEAKPHP_STR')
      onData('EAM:{"type":"statement.started","index":0,"line":1,"code":"echo 1;"}\n')
    })
    const events: any[] = []

    await client.executeStreaming('echo 1;', undefined, event => events.push(event))

    expect(mockKubectlInstance.execStream).toHaveBeenCalledWith(
      expect.stringMatching(/execute-stream [^ ]+ --query-log=false --tweakphp-run=[a-f0-9]{32}$/),
      conn,
      expect.any(Function),
      60_000,
      expect.any(Function),
      undefined
    )
    expect(events).toEqual([{ type: 'statement.started', index: 0, line: 1, code: 'echo 1;' }])
  })

  it('stops a remote PHP process by pid inside the pod', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.kill.mockResolvedValue(undefined)

    await client.stop(4321)

    expect(mockKubectlInstance.kill).toHaveBeenCalledWith(4321, conn, 'TERM', `--tweakphp-run=${client.executionToken}`)
  })

  it('passes the phar basename and the signal to the pod kill', async () => {
    const conn = {
      type: 'kubectl',
      path: '/app',
      namespace: 'default',
      pod: 'my-pod',
      client_path: '/srv/client-8.2.phar',
    } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.kill.mockResolvedValue(undefined)

    await client.stop(4321, 'KILL')

    expect(mockKubectlInstance.kill).toHaveBeenCalledWith(4321, conn, 'KILL', `--tweakphp-run=${client.executionToken}`)
  })

  it('does not attempt a remote kill when no pid is known', async () => {
    const client = new KubectlClient({ type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any)
    mockKubectlInstance = (client as any).kubectl

    await client.stop()

    expect(mockKubectlInstance.kill).not.toHaveBeenCalled()
  })

  it('survives a failing remote kill', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = new KubectlClient({ type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.kill.mockRejectedValue(new Error('pod gone'))

    await expect(client.stop(4321)).resolves.toBeUndefined()
    consoleError.mockRestore()
  })

  it('executes code with the query log flag', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.exec.mockResolvedValue('output\n')

    await client.execute('echo 1;')

    expect(mockKubectlInstance.exec).toHaveBeenCalledWith(
      expect.stringMatching(/execute [^ ]+ --query-log=false$/),
      conn,
      60_000
    )
  })

  it('enables the query log only when enabled and the output is stacked', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.exec.mockResolvedValue('output\n')
    mockSettings.queryLog = true
    mockSettings.outputMode = 'stacked'

    await client.execute('echo 1;')
    expect(mockKubectlInstance.exec).toHaveBeenCalledWith(
      expect.stringMatching(/execute [^ ]+ --query-log=true$/),
      conn,
      60_000
    )

    mockSettings.outputMode = 'output'
    await client.execute('echo 1;')
    expect(mockKubectlInstance.exec).toHaveBeenCalledWith(
      expect.stringMatching(/execute [^ ]+ --query-log=false$/),
      conn,
      60_000
    )
  })

  it('remoteUploadFile calls kubectl.uploadFile', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl

    await client.remoteUploadFile('/local/path', '/remote/path')
    expect(mockKubectlInstance.uploadFile).toHaveBeenCalledWith('/local/path', '/remote/path', conn)
  })

  it('getHomePath executes a POSIX command without host-shell quoting', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.exec.mockResolvedValue('/root\n')

    const home = await client.getHomePath()
    expect(home).toBe('/root')
    expect(mockKubectlInstance.exec).toHaveBeenCalledWith('printf %s "$HOME"', conn)
  })

  it('falls back to /tmp when the Kubernetes home directory is not writable', async () => {
    const conn = { type: 'kubectl', path: '/app', namespace: 'default', pod: 'my-pod' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.exec
      .mockResolvedValueOnce('8.3\n')
      .mockResolvedValueOnce('/readonly\n')
      .mockResolvedValueOnce('not_found\n')
      .mockRejectedValueOnce(new Error('Read-only file system'))
      .mockResolvedValueOnce('not_found\n')
      .mockResolvedValueOnce('')

    await client.setup()

    expect(client.connection.client_path).toBe('/tmp/.tweakphp/client-8.3.phar')
    expect(mockKubectlInstance.uploadFile).toHaveBeenCalledWith(
      expect.any(String),
      '/tmp/.tweakphp/client-8.3.phar',
      conn
    )
  })

  it('getContextsAction retrieves contexts from Kubectl utility', async () => {
    const client = new KubectlClient({ type: 'kubectl' } as any)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.getContexts.mockResolvedValue(['context-1', 'context-2'])

    const result = await (client as any).action('getContexts')
    expect(result).toEqual(['context-1', 'context-2'])
    expect(mockKubectlInstance.getContexts).toHaveBeenCalled()
  })

  it('getNamespacesAction retrieves namespaces from Kubectl utility', async () => {
    const conn = { type: 'kubectl', context: 'my-context' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.getNamespaces.mockResolvedValue(['ns-1', 'ns-2'])

    const result = await (client as any).action('getNamespaces')
    expect(result).toEqual(['ns-1', 'ns-2'])
    expect(mockKubectlInstance.getNamespaces).toHaveBeenCalledWith(conn)
  })

  it('getPodsAction retrieves pods from Kubectl utility', async () => {
    const conn = { type: 'kubectl', context: 'my-context', namespace: 'ns-1' } as any
    const client = new KubectlClient(conn)
    mockKubectlInstance = (client as any).kubectl
    mockKubectlInstance.getPods.mockResolvedValue(['pod-1', 'pod-2'])

    const result = await (client as any).action('getPods')
    expect(result).toEqual(['pod-1', 'pod-2'])
    expect(mockKubectlInstance.getPods).toHaveBeenCalledWith(conn)
  })
})
