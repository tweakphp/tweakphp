import * as fs from 'node:fs'
import path from 'node:path'
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { app, dialog, shell } from 'electron'
import {
  CancellationTokenSource,
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from 'vscode-jsonrpc/node'
import {
  CopilotCommand,
  CopilotCompletionItem,
  CopilotInlineCompletionRequest,
  CopilotInlineCompletionResponse,
  CopilotSignInResult,
  CopilotStatus,
  CopilotStatusKind,
} from '../../types/copilot.type.ts'

export interface CopilotLspConnection {
  sendRequest<T = any>(method: string, params?: unknown, token?: unknown): Promise<T>
  sendNotification(method: string, params?: unknown): Promise<void>
  onNotification(handler: (method: string, params: any) => void): void
  onRequest(handler: (method: string, params: any) => unknown): void
  listen(): void
  dispose(): void
}

export interface CopilotLspOptions {
  notify?: (channel: string, payload?: unknown) => void
  resolveEntry?: () => string
  createConnection?: () => { connection: CopilotLspConnection; process: ChildProcessWithoutNullStreams | null }
  openExternal?: (url: string) => Promise<void>
}

interface TrackedDocument {
  uri: string
  languageId: string
  version: number
  text: string
}

const DEFAULT_VERIFICATION_URI = 'https://github.com/login/device'

const defaultStatus = (): CopilotStatus => ({
  signedIn: false,
  user: null,
  kind: 'Inactive',
  busy: false,
  message: null,
})

const isCancellationError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: number; message?: string }
  // LSP RequestCancelled (-32800), ServerCancelled (-32802), or vscode-jsonrpc cancelled
  if (err.code === -32800 || err.code === -32802) return true
  const msg = err.message ?? ''
  return /cancel/i.test(msg)
}

export const resolveCopilotLanguageServerEntry = (): string => {
  const candidates: string[] = []
  try {
    const pkgJson = require.resolve('@github/copilot-language-server/package.json')
    const entry = path.join(path.dirname(pkgJson), 'dist', 'language-server.js')
    candidates.push(entry.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`), entry)
  } catch {
    // Fall back to app path lookup when require.resolve cannot locate the package.
  }

  const appPath = app.getAppPath()
  const fallback = path.join(
    appPath,
    'node_modules',
    '@github',
    'copilot-language-server',
    'dist',
    'language-server.js'
  )
  candidates.push(
    fallback.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`),
    fallback
  )

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }

  throw new Error('Could not locate @github/copilot-language-server/dist/language-server.js')
}

/**
 * Manages the official `@github/copilot-language-server` process over LSP stdio.
 * All authentication, token refreshes, and inline completion requests go through
 * GitHub's supported Language Server Protocol interface.
 */
export class CopilotLspService {
  private readonly notify: (channel: string, payload?: unknown) => void
  private readonly resolveEntry: () => string
  private readonly createConnectionFn?: () => {
    connection: CopilotLspConnection
    process: ChildProcessWithoutNullStreams | null
  }
  private readonly openExternal: (url: string) => Promise<void>

  private connection: CopilotLspConnection | null = null
  private childProcess: ChildProcessWithoutNullStreams | null = null
  private startPromise: Promise<void> | null = null
  private signInPromise: Promise<CopilotSignInResult> | null = null
  private status: CopilotStatus = defaultStatus()
  private readonly openedDocuments = new Map<string, TrackedDocument>()
  private readonly activeCompletions = new Map<string, CancellationTokenSource>()
  private workspaceFolderUri: string | null = null

  constructor(options: CopilotLspOptions = {}) {
    this.notify = options.notify ?? (() => {})
    this.resolveEntry = options.resolveEntry ?? resolveCopilotLanguageServerEntry
    this.createConnectionFn = options.createConnection
    this.openExternal = options.openExternal ?? (url => shell.openExternal(url))
  }

  /**
   * Starts and initializes the Copilot language server if it is not already running.
   */
  public async ensureStarted(): Promise<void> {
    if (this.connection) {
      return
    }
    if (this.startPromise) {
      return this.startPromise
    }

    this.startPromise = this.startServer().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  /**
   * Stops the Copilot language server process cleanly.
   */
  public async stop(): Promise<void> {
    for (const cts of this.activeCompletions.values()) {
      cts.cancel()
      cts.dispose()
    }
    this.activeCompletions.clear()

    const conn = this.connection
    const proc = this.childProcess
    this.connection = null
    this.childProcess = null
    this.openedDocuments.clear()
    this.status = defaultStatus()

    if (conn) {
      try {
        await Promise.race([conn.sendRequest('shutdown', null), new Promise(resolve => setTimeout(resolve, 1000))])
        await conn.sendNotification('exit')
      } catch {
        // Best-effort shutdown.
      }
      try {
        conn.dispose()
      } catch {
        // Ignore disposal errors.
      }
    }

    if (proc && !proc.killed) {
      proc.kill()
    }
  }

  /**
   * Returns the current Copilot authentication and server status.
   */
  public async getStatus(): Promise<CopilotStatus> {
    await this.ensureStarted()
    await this.refreshStatus()
    return { ...this.status }
  }

  /**
   * Initiates GitHub OAuth device flow through the official Copilot language server.
   */
  public async signIn(): Promise<CopilotSignInResult> {
    if (this.signInPromise) {
      return this.signInPromise
    }

    this.signInPromise = this.performSignIn().finally(() => {
      this.signInPromise = null
    })
    return this.signInPromise
  }

  /**
   * Signs out of GitHub Copilot via the language server.
   */
  public async signOut(): Promise<void> {
    await this.ensureStarted()
    await this.connection!.sendRequest('signOut', {})
    this.status = {
      signedIn: false,
      user: null,
      kind: 'Error',
      busy: false,
      message: null,
    }
    this.emitStatusChanged()
  }

  /**
   * Updates the active workspace folder so Copilot gets project context.
   */
  public async setWorkspaceFolder(folderPath: string | null): Promise<void> {
    const nextUri = folderPath ? this.toFileUri(folderPath) : null
    if (nextUri === this.workspaceFolderUri) {
      return
    }

    const prevUri = this.workspaceFolderUri
    this.workspaceFolderUri = nextUri

    if (!this.connection) {
      return
    }

    const added = nextUri ? [{ uri: nextUri, name: path.basename(folderPath!) || 'workspace' }] : []
    const removed = prevUri ? [{ uri: prevUri, name: 'workspace' }] : []
    await this.connection.sendNotification('workspace/didChangeWorkspaceFolders', {
      event: { added, removed },
    })
  }

  public async didOpen(doc: TrackedDocument): Promise<void> {
    this.openedDocuments.set(doc.uri, { ...doc })
    await this.ensureStarted()
    await this.connection!.sendNotification('textDocument/didOpen', {
      textDocument: {
        uri: doc.uri,
        languageId: doc.languageId,
        version: doc.version,
        text: doc.text,
      },
    })
  }

  public async didChange(params: { uri: string; version: number; text: string; languageId?: string }): Promise<void> {
    const existing = this.openedDocuments.get(params.uri)
    if (!existing) {
      await this.didOpen({
        uri: params.uri,
        languageId: params.languageId ?? 'php',
        version: params.version,
        text: params.text,
      })
      return
    }

    existing.version = params.version
    existing.text = params.text
    await this.ensureStarted()
    await this.connection!.sendNotification('textDocument/didChange', {
      textDocument: {
        uri: params.uri,
        version: params.version,
      },
      contentChanges: [{ text: params.text }],
    })
  }

  public async didFocus(uri: string | null): Promise<void> {
    if (!this.connection) return
    await this.connection.sendNotification('textDocument/didFocus', uri ? { textDocument: { uri } } : {})
  }

  public async didClose(uri: string): Promise<void> {
    this.openedDocuments.delete(uri)
    if (!this.connection) return
    await this.connection.sendNotification('textDocument/didClose', {
      textDocument: { uri },
    })
  }

  /**
   * Requests inline ("ghost text") completions from the Copilot language server.
   */
  public async getInlineCompletions(params: CopilotInlineCompletionRequest): Promise<CopilotInlineCompletionResponse> {
    await this.ensureStarted()

    if (!this.status.signedIn) {
      await this.refreshStatus()
      if (!this.status.signedIn) {
        return {
          items: [],
          error: 'Sign in to GitHub Copilot from Settings to use autocomplete.',
        }
      }
    }

    const cts = new CancellationTokenSource()
    this.activeCompletions.set(params.requestId, cts)

    try {
      const response = await this.connection!.sendRequest<{ items?: CopilotCompletionItem[] }>(
        'textDocument/inlineCompletion',
        {
          textDocument: {
            uri: params.uri,
            version: params.version,
          },
          position: params.position,
          context: {
            triggerKind: params.triggerKind,
          },
          formattingOptions: params.formattingOptions ?? {
            tabSize: 4,
            insertSpaces: true,
          },
        },
        cts.token
      )

      return {
        items: Array.isArray(response?.items) ? response.items : [],
        error: null,
      }
    } catch (error) {
      if (cts.token.isCancellationRequested || isCancellationError(error)) {
        return { items: [], error: null }
      }
      return {
        items: [],
        error: error instanceof Error ? error.message : String(error),
      }
    } finally {
      this.activeCompletions.delete(params.requestId)
      cts.dispose()
    }
  }

  public cancelInlineCompletion(requestId: string): void {
    const cts = this.activeCompletions.get(requestId)
    if (cts) {
      cts.cancel()
    }
  }

  public async didShowCompletion(item: CopilotCompletionItem): Promise<void> {
    if (!this.connection) return
    await this.connection.sendNotification('textDocument/didShowCompletion', { item })
  }

  public async acceptCompletion(command: CopilotCommand): Promise<void> {
    if (!this.connection) return
    await this.connection.sendRequest('workspace/executeCommand', command)
  }

  private async startServer(): Promise<void> {
    const { connection, process: proc } = this.createConnectionFn
      ? this.createConnectionFn()
      : this.spawnLanguageServer()

    this.connection = connection
    this.childProcess = proc

    if (proc) {
      proc.on('exit', () => {
        if (this.childProcess === proc) {
          this.connection = null
          this.childProcess = null
          this.openedDocuments.clear()
        }
      })
      proc.stderr.on('data', chunk => {
        const message = chunk.toString().trim()
        if (message) {
          console.warn('[copilot-lsp stderr]', message)
        }
      })
    }

    connection.onNotification((method, params) => {
      this.handleNotification(method, params)
    })

    connection.onRequest((method, params) => {
      return this.handleServerRequest(method, params)
    })

    connection.listen()

    const version = app.getVersion()
    const workspaceFolders = this.workspaceFolderUri ? [{ uri: this.workspaceFolderUri, name: 'workspace' }] : null

    await connection.sendRequest('initialize', {
      processId: process.pid,
      rootUri: this.workspaceFolderUri,
      workspaceFolders,
      capabilities: {
        workspace: { workspaceFolders: true },
        window: { showDocument: { support: true } },
      },
      initializationOptions: {
        editorInfo: {
          name: 'TweakPHP',
          version,
        },
        editorPluginInfo: {
          name: 'tweakphp-copilot',
          version,
        },
      },
    })

    await connection.sendNotification('initialized', {})
    await connection.sendNotification('workspace/didChangeConfiguration', {
      settings: {},
    })

    await this.refreshStatus()
  }

  private spawnLanguageServer(): {
    connection: CopilotLspConnection
    process: ChildProcessWithoutNullStreams
  } {
    const entry = this.resolveEntry()
    const proc = spawn(process.execPath, [entry, '--stdio'], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const connection = createMessageConnection(
      new StreamMessageReader(proc.stdout),
      new StreamMessageWriter(proc.stdin)
    ) as unknown as CopilotLspConnection

    return { connection, process: proc }
  }

  private async performSignIn(): Promise<CopilotSignInResult> {
    await this.ensureStarted()

    const response = await this.connection!.sendRequest<{
      status?: string
      user?: string
      userCode?: string
      verificationUri?: string
      command?: CopilotCommand
    }>('signIn', {})

    if (response?.status === 'OK') {
      await this.refreshStatus()
      return {
        success: true,
        user: response.user ?? this.status.user,
        error: null,
      }
    }

    if (response?.userCode) {
      this.notify('copilot:sign-in-code', {
        userCode: response.userCode,
        verificationUri: response.verificationUri || DEFAULT_VERIFICATION_URI,
      })
    }

    if (response?.command) {
      await this.connection!.sendRequest('workspace/executeCommand', response.command)
    }

    await this.refreshStatus()

    if (!this.status.signedIn) {
      return {
        success: false,
        user: null,
        error: this.status.message || 'GitHub Copilot authorization did not complete.',
      }
    }

    return {
      success: true,
      user: this.status.user,
      error: null,
    }
  }

  private async refreshStatus(): Promise<void> {
    if (!this.connection) return
    try {
      const res = await this.connection.sendRequest<{ status?: string; user?: string }>('checkStatus', {})
      const signedIn = res?.status === 'OK'
      this.status = {
        ...this.status,
        signedIn,
        user: res?.user ?? null,
        kind: signedIn ? 'Normal' : this.status.kind === 'Normal' ? 'Error' : this.status.kind,
      }
      this.emitStatusChanged()
    } catch {
      // Ignore transient checkStatus errors during startup.
    }
  }

  private handleNotification(method: string, params: any): void {
    if (method === 'didChangeStatus') {
      const kind = (params?.kind as CopilotStatusKind) || this.status.kind
      this.status = {
        ...this.status,
        kind,
        busy: Boolean(params?.busy),
        message: typeof params?.message === 'string' && params.message ? params.message : null,
      }
      this.emitStatusChanged()
      return
    }

    if (method === 'didChangeStatus/v2' && Array.isArray(params?.statuses)) {
      const authStatus = params.statuses.find((item: any) => item?.category === 'auth')
      if (authStatus) {
        const signedIn = authStatus.result?.status === 'OK'
        this.status = {
          ...this.status,
          signedIn,
          user: authStatus.result?.user ?? null,
          kind: (authStatus.kind as CopilotStatusKind) || (signedIn ? 'Normal' : 'Error'),
        }
        this.emitStatusChanged()
      }
      return
    }

    if (method === 'window/logMessage' && params?.message) {
      // Type 1 = Error, Type 2 = Warning
      if (params.type === 1) {
        console.error('[copilot-lsp]', params.message)
      } else if (params.type === 2) {
        console.warn('[copilot-lsp]', params.message)
      }
    }
  }

  private async handleServerRequest(method: string, params: any): Promise<unknown> {
    if (method === 'window/showDocument' && typeof params?.uri === 'string') {
      await this.openExternal(params.uri).catch(() => {})
      return { success: true }
    }

    if (method === 'workspace/configuration' && Array.isArray(params?.items)) {
      return params.items.map(() => ({}))
    }

    if (method === 'window/showMessageRequest' && typeof params?.message === 'string') {
      const actions: Array<{ title: string }> = Array.isArray(params.actions) ? params.actions : []
      if (actions.length > 0) {
        const result = await dialog.showMessageBox({
          type: params.type === 1 ? 'error' : params.type === 2 ? 'warning' : 'info',
          title: 'GitHub Copilot',
          message: params.message,
          buttons: actions.map(a => a.title),
        })
        return actions[result.response] ?? null
      }
      return null
    }

    return null
  }

  private emitStatusChanged(): void {
    this.notify('copilot:status-changed', { ...this.status })
  }

  private toFileUri(filePath: string): string {
    const normalized = path.resolve(filePath).replace(/\\/g, '/')
    return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`
  }
}
