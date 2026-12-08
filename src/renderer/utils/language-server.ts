import { LanguageServer } from '../../types/settings.type'

// WSL UNC paths (`\\wsl$...`, `\\wsl.localhost...`, also seen with forward
// slashes) are served through the WSL 9P filesystem bridge where the language
// server's file watching and indexing misbehave. The LSP is disabled for those
// paths only — not for Windows as a whole.
export const isWslWorkspacePath = (workspacePath: string | undefined): boolean =>
  /^[\\/]{2}wsl(\.localhost|\$)[\\/]/i.test(workspacePath ?? '')

// Projects without a local path (remote-only) or hosted behind the WSL 9P
// network bridge cannot run the local LSP, so the status bar shows a neutral
// indicator instead of a misleading disconnected state.
export const getLspUnavailableReason = (tab: { path?: string } | null | undefined): string | null => {
  if (!tab) return null
  if (!tab.path) return 'LSP is not available for remote-only projects'
  if (isWslWorkspacePath(tab.path)) return 'LSP is not available for WSL workspaces'
  return null
}

const DEFAULT_EXCLUDED_FILES = [
  '**/.git/**',
  '**/CVS/**',
  '**/.DS_Store/**',
  '**/node_modules/**',
  '**/vendor/**/{Tests,tests}/**',
  '**/vendor/**/vendor/**',
]

export const intelephenseStoragePath = (tempDir: string, workspacePath: string): string =>
  `${tempDir.replace(/[\\/]+$/, '')}/tweakphp-intelephense-${encodeURIComponent(workspacePath || '')}`

export interface IntelephenseInitializationOptions {
  storagePath: string
  licenceKey?: string
  environment: string
  clearCache: boolean
  files: {
    maxSize: number
    exclude: string[]
  }
}

export interface PhpantomInitializationOptions {
  indexing: {
    exclude: string[]
  }
}

export type LanguageServerInitializationOptions = IntelephenseInitializationOptions | PhpantomInitializationOptions

export const buildIntelephenseInitializationOptions = (options: {
  workspacePath: string
  tempDir: string
  licenseKey?: string
}): IntelephenseInitializationOptions => ({
  storagePath: intelephenseStoragePath(options.tempDir, options.workspacePath),
  licenceKey: options.licenseKey || undefined,
  environment: options.workspacePath,
  clearCache: true,
  files: {
    maxSize: 100_000_000,
    exclude: [...DEFAULT_EXCLUDED_FILES],
  },
})

// PHPantom requires no initializationOptions; mirror the excluded files as
// gitignore-style patterns, which merge with the project's own .phpantom.toml.
export const buildPhpantomInitializationOptions = (): PhpantomInitializationOptions => ({
  indexing: {
    exclude: [...DEFAULT_EXCLUDED_FILES],
  },
})

export const buildLanguageServerInitializationOptions = (options: {
  languageServer: LanguageServer
  workspacePath: string
  tempDir: string
  intelephenseLicenseKey?: string
}): LanguageServerInitializationOptions =>
  options.languageServer === 'phpantom'
    ? buildPhpantomInitializationOptions()
    : buildIntelephenseInitializationOptions({
        workspacePath: options.workspacePath,
        tempDir: options.tempDir,
        licenseKey: options.intelephenseLicenseKey,
      })

export interface LanguageClientHandle {
  isRunning: () => boolean
  stop: () => Promise<void>
}

export interface WebSocketHandle {
  readyState: number
  close: () => void
}

const WS_CONNECTING = 0
const WS_OPEN = 1

/**
 * Stops a running LSP client only while its transport socket is still open,
 * swallowing shutdown rejections so unmounting never throws on a closing socket
 * or a client stuck in `starting` / `startFailed`.
 */
export const stopLanguageClientSafely = async (
  client: LanguageClientHandle | null | undefined,
  hasOpenSocket: () => boolean = () => true
): Promise<void> => {
  if (!client || !client.isRunning() || !hasOpenSocket()) {
    return
  }

  try {
    await client.stop()
  } catch {
    // Transport may close mid-shutdown; handleConnectionClosed handles cleanup.
  }
}

export const hasOpenWebSocket = (sockets: Iterable<WebSocketHandle>): boolean => {
  for (const socket of sockets) {
    if (socket.readyState === WS_OPEN) {
      return true
    }
  }
  return false
}

export const closeWebSockets = (
  sockets: Iterable<WebSocketHandle>,
  options: { onlyConnecting?: boolean } = {}
): void => {
  for (const socket of sockets) {
    const shouldClose = options.onlyConnecting
      ? socket.readyState === WS_CONNECTING
      : socket.readyState === WS_CONNECTING || socket.readyState === WS_OPEN
    if (shouldClose) {
      socket.close()
    }
  }
}
