import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CopilotLspConnection, CopilotLspService } from './copilot-lsp'

vi.mock('electron', () => ({
  app: {
    getVersion: () => '0.15.0',
    getAppPath: () => '/app',
  },
  dialog: {
    showMessageBox: vi.fn().mockResolvedValue({ response: 0 }),
  },
  shell: {
    openExternal: vi.fn().mockResolvedValue(undefined),
  },
}))

const createMockConnection = () => {
  let notificationHandler: ((method: string, params: any) => void) | null = null
  let requestHandler: ((method: string, params: any) => unknown) | null = null

  const connection: CopilotLspConnection = {
    sendRequest: vi.fn(),
    sendNotification: vi.fn().mockResolvedValue(undefined),
    onNotification: vi.fn(handler => {
      notificationHandler = handler
    }),
    onRequest: vi.fn(handler => {
      requestHandler = handler
    }),
    listen: vi.fn(),
    dispose: vi.fn(),
  }

  return {
    connection,
    emitNotification: (method: string, params: any) => notificationHandler?.(method, params),
    invokeServerRequest: (method: string, params: any) => requestHandler?.(method, params),
  }
}

describe('CopilotLspService', () => {
  let notify: ReturnType<typeof vi.fn>
  let openExternal: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    notify = vi.fn()
    openExternal = vi.fn().mockResolvedValue(undefined)
  })

  const makeService = (mock: ReturnType<typeof createMockConnection>) =>
    new CopilotLspService({
      notify: notify as any,
      openExternal: openExternal as any,
      createConnection: () => ({ connection: mock.connection, process: null }),
    })

  it('initializes the language server with TweakPHP editorInfo and checks status', async () => {
    const mock = createMockConnection()
    vi.mocked(mock.connection.sendRequest).mockImplementation(async method => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'OK', user: 'octocat' }
      return null
    })

    const service = makeService(mock)
    const status = await service.getStatus()

    expect(mock.connection.sendRequest).toHaveBeenCalledWith(
      'initialize',
      expect.objectContaining({
        initializationOptions: {
          editorInfo: { name: 'TweakPHP', version: '0.15.0' },
          editorPluginInfo: { name: 'tweakphp-copilot', version: '0.15.0' },
        },
      })
    )
    expect(mock.connection.sendNotification).toHaveBeenCalledWith('initialized', {})
    expect(mock.connection.sendNotification).toHaveBeenCalledWith('workspace/didChangeConfiguration', {
      settings: {},
    })
    expect(status).toEqual({
      signedIn: true,
      user: 'octocat',
      kind: 'Normal',
      busy: false,
      message: null,
    })
  })

  it('runs signIn via LSP and notifies the renderer of the user code', async () => {
    const mock = createMockConnection()
    let signedIn = false
    vi.mocked(mock.connection.sendRequest).mockImplementation(async (method, params: any) => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return signedIn ? { status: 'OK', user: 'octocat' } : { status: 'NotSignedIn' }
      if (method === 'signIn') {
        return {
          userCode: 'ABCD-1234',
          command: { command: 'github.copilot.finishDeviceFlow', arguments: [], title: 'Sign in' },
        }
      }
      if (method === 'workspace/executeCommand' && params?.command === 'github.copilot.finishDeviceFlow') {
        signedIn = true
        return { status: 'OK', user: 'octocat' }
      }
      return null
    })

    const service = makeService(mock)
    const result = await service.signIn()

    expect(notify).toHaveBeenCalledWith('copilot:sign-in-code', {
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
    })
    expect(mock.connection.sendRequest).toHaveBeenCalledWith('workspace/executeCommand', {
      command: 'github.copilot.finishDeviceFlow',
      arguments: [],
      title: 'Sign in',
    })
    expect(result).toEqual({
      success: true,
      user: 'octocat',
      error: null,
    })
  })

  it('handles signOut and emits signed-out status', async () => {
    const mock = createMockConnection()
    vi.mocked(mock.connection.sendRequest).mockImplementation(async method => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'OK', user: 'octocat' }
      if (method === 'signOut') return { status: 'NotSignedIn' }
      return null
    })

    const service = makeService(mock)
    await service.getStatus()
    await service.signOut()

    expect(mock.connection.sendRequest).toHaveBeenCalledWith('signOut', {})
    expect(notify).toHaveBeenLastCalledWith(
      'copilot:status-changed',
      expect.objectContaining({
        signedIn: false,
        user: null,
      })
    )
  })

  it('requests inline completions and handles telemetry calls', async () => {
    const mock = createMockConnection()
    const completionItem = {
      insertText: 'return $a + $b;',
      range: { start: { line: 1, character: 4 }, end: { line: 1, character: 4 } },
      command: { command: 'github.copilot.didAcceptCompletionItem', arguments: ['item-1'] },
    }
    vi.mocked(mock.connection.sendRequest).mockImplementation(async method => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'OK', user: 'octocat' }
      if (method === 'textDocument/inlineCompletion') return { items: [completionItem] }
      return null
    })

    const service = makeService(mock)
    await service.didOpen({ uri: 'file:///project/tab1.php', languageId: 'php', version: 1, text: '<?php\n' })
    await service.didChange({ uri: 'file:///project/tab1.php', version: 2, text: '<?php\n    ' })

    const res = await service.getInlineCompletions({
      requestId: 'req-1',
      uri: 'file:///project/tab1.php',
      version: 2,
      position: { line: 1, character: 4 },
      triggerKind: 2,
    })

    expect(res).toEqual({ items: [completionItem], error: null })

    await service.didShowCompletion(completionItem)
    expect(mock.connection.sendNotification).toHaveBeenCalledWith('textDocument/didShowCompletion', {
      item: completionItem,
    })

    await service.acceptCompletion(completionItem.command)
    expect(mock.connection.sendRequest).toHaveBeenCalledWith('workspace/executeCommand', completionItem.command)
  })

  it('cancels active inline completion requests cleanly', async () => {
    const mock = createMockConnection()
    vi.mocked(mock.connection.sendRequest).mockImplementation(async (method, _params, token: any) => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'OK', user: 'octocat' }
      if (method === 'textDocument/inlineCompletion') {
        return new Promise((_resolve, reject) => {
          token.onCancellationRequested(() => {
            reject(Object.assign(new Error('Request cancelled'), { code: -32800 }))
          })
        })
      }
      return null
    })

    const service = makeService(mock)
    const pending = service.getInlineCompletions({
      requestId: 'req-cancel',
      uri: 'file:///project/tab1.php',
      version: 1,
      position: { line: 0, character: 0 },
      triggerKind: 2,
    })

    await new Promise(resolve => setTimeout(resolve, 10))
    service.cancelInlineCompletion('req-cancel')

    const res = await pending
    expect(res).toEqual({ items: [], error: null })
  })

  it('updates status from didChangeStatus notifications and opens external URLs on window/showDocument', async () => {
    const mock = createMockConnection()
    vi.mocked(mock.connection.sendRequest).mockImplementation(async method => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'NotSignedIn' }
      return null
    })

    const service = makeService(mock)
    await service.ensureStarted()

    mock.emitNotification('didChangeStatus', {
      kind: 'Warning',
      busy: true,
      message: 'Rate limit approaching',
    })

    expect(notify).toHaveBeenCalledWith(
      'copilot:status-changed',
      expect.objectContaining({
        kind: 'Warning',
        busy: true,
        message: 'Rate limit approaching',
      })
    )

    const showResult = await mock.invokeServerRequest('window/showDocument', {
      uri: 'https://github.com/login/device',
      external: true,
    })
    expect(openExternal).toHaveBeenCalledWith('https://github.com/login/device')
    expect(showResult).toEqual({ success: true })
  })

  it('shuts down the language server cleanly on stop()', async () => {
    const mock = createMockConnection()
    vi.mocked(mock.connection.sendRequest).mockImplementation(async method => {
      if (method === 'initialize') return { capabilities: {} }
      if (method === 'checkStatus') return { status: 'OK', user: 'octocat' }
      return null
    })

    const service = makeService(mock)
    await service.ensureStarted()
    await service.stop()

    expect(mock.connection.sendRequest).toHaveBeenCalledWith('shutdown', null)
    expect(mock.connection.sendNotification).toHaveBeenCalledWith('exit')
    expect(mock.connection.dispose).toHaveBeenCalled()
  })
})
