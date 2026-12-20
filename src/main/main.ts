import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import path, { join } from 'path'
import log from 'electron-log/main'

import * as dotenv from 'dotenv'
import * as source from './source'
import * as client from './client/index.ts'
import * as settings from './settings'
import * as lsp from './lsp/index'
import * as laravel from './laravel'
import * as updater from './system/updater.ts'
import * as link from './system/link.ts'
import * as tray from './system/tray.ts'
import * as omarchyTheme from './system/omarchy-theme.ts'
import * as mcp from './mcp/index.ts'

import { runMigrations } from './db/migration.ts'
import { initStorageIpc } from './ipc/storage-ipc.ts'

import url from 'url'

import { fixPath } from './utils/fix-path.ts'
import { AiCompletion } from './tools/ai-completion.ts'
import { CopilotLspService } from './tools/copilot-lsp.ts'
import { Tab } from '../types/tab.type.ts'
import { initLogger } from './utils/logger.ts'

Object.assign(console, log.functions)

initLogger(log, settings.settingsDir, 7)

runMigrations()
initStorageIpc()

fixPath()

dotenv.config()

export let window: BrowserWindow

const RESIZE_SAVE_DEBOUNCE_MS = 300
let resizeSaveTimer: NodeJS.Timeout | null = null

const saveWindowSize = () => {
  if (!window || window.isDestroyed()) return
  const [width, height] = window.getSize()
  settings.setSettings({
    ...settings.getSettings(),
    windowWidth: width,
    windowHeight: height,
  })
}

const flushPendingWindowSizeSave = () => {
  if (resizeSaveTimer) {
    clearTimeout(resizeSaveTimer)
    resizeSaveTimer = null
    saveWindowSize()
  }
}

const DEFAULT_TITLE_BAR_OVERLAY = {
  color: '#282a36',
  symbolColor: '#f8f8f2',
  height: 37,
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i

const createMainWindow = async () => {
  const isMac = process.platform === 'darwin'
  const isWin = process.platform === 'win32'

  window = new BrowserWindow({
    title: 'TweakPHP',
    minWidth: 640,
    minHeight: 400,
    width: settings.getSettings().windowWidth,
    height: settings.getSettings().windowHeight,
    show: false,
    maximizable: true,
    minimizable: true,
    resizable: true,
    ...(isMac ? { titleBarStyle: 'hiddenInset' } : {}),
    ...(isWin
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: DEFAULT_TITLE_BAR_OVERLAY,
          backgroundColor: DEFAULT_TITLE_BAR_OVERLAY.color,
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      devTools: !app.isPackaged,
    },
    alwaysOnTop: false,
    center: true,
    icon: app.isPackaged
      ? path.join(process.resourcesPath, 'build/icon.png')
      : path.join(__dirname, '../build/icon.png'),
  })

  window.setMenuBarVisibility(false)

  window.webContents.on('did-finish-load', async () => {
    try {
      window.once('show', async () => {
        setTimeout(async () => {
          await laravel.init(window)
          await lsp.init()
          await updater.checkForUpdates()
        }, 1500)
      })

      window.show()
    } catch (error) {
      console.error(error)
    } finally {
      window.setProgressBar(-1)
    }
  })

  window.on('close', (): void => {
    flushPendingWindowSizeSave()
    window.webContents.send('ssh.disconnect')
  })

  window.on('closed', (): void => {
    app.exit(0)
  })

  window.on('resize', (): void => {
    if (resizeSaveTimer) {
      clearTimeout(resizeSaveTimer)
    }
    resizeSaveTimer = setTimeout(() => {
      resizeSaveTimer = null
      saveWindowSize()
    }, RESIZE_SAVE_DEBOUNCE_MS)
  })

  const isDev: boolean = process.env.NODE_ENV === 'development'

  const route = isDev
    ? `http://localhost:${process.env.VITE_SERVER_PORT || 4999}`
    : url.format({
        pathname: join(__dirname, 'app', 'index.html'),
        protocol: 'file:',
        slashes: true,
      })

  await window.loadURL(route)

  isDev && window.webContents.openDevTools()
}

ipcMain.on('init', event => {
  event.sender.send('init.reply', {
    settings: settings.getSettings(),
    omarchyTheme: omarchyTheme.getCurrentTheme(),
  })
})

ipcMain.on('window:title-bar-overlay', (_event, payload: { color?: unknown; symbolColor?: unknown } | undefined) => {
  if (process.platform !== 'win32' || !window || window.isDestroyed()) return
  const color = typeof payload?.color === 'string' && HEX_COLOR_RE.test(payload.color) ? payload.color : null
  const symbolColor =
    typeof payload?.symbolColor === 'string' && HEX_COLOR_RE.test(payload.symbolColor) ? payload.symbolColor : null
  if (!color || !symbolColor) return

  window.setTitleBarOverlay({
    color,
    symbolColor,
    height: DEFAULT_TITLE_BAR_OVERLAY.height,
  })
  window.setBackgroundColor(color)
})

const initializeModules = async () => {
  await Promise.all([
    settings.init(),
    tray.init(),
    omarchyTheme.init(() => window),
    updater.init(),
    link.init(),
    client.init(),
    source.init(),
    mcp.init(),
  ])
}

app.whenReady().then(async () => {
  try {
    await createMainWindow()
    await initializeModules()
  } catch (error) {
    console.error('Failed to start TweakPHP:', error)
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('TweakPHP failed to start', message)
    app.exit(1)
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', async () => {
  omarchyTheme.stop()
  await lsp.shutdown()
  await copilotLsp.stop()
  const mcpServer = mcp.getMCPServer()
  if (mcpServer.isRunning()) {
    await mcpServer.stop()
  }
})

ipcMain.on('lsp.restart', async event => {
  console.log('Received request to restart LSP server.')

  try {
    await lsp.shutdown()
    console.log('Previous LSP server shut down. Restarting...')
    await lsp.init()
    console.log('LSP server restarted successfully.')
    event.sender.send('lsp.restart.success')
  } catch (error) {
    console.error('Failed to restart LSP server:', error)
    event.sender.send('lsp.restart.error', error)
  }
})

const copilotLsp = new CopilotLspService({
  notify: (channel, payload) => {
    window?.webContents?.send(channel, payload)
  },
})
const aiService = new AiCompletion()

ipcMain.handle('ai:get-completion', async (_event, { context, tab }) => {
  try {
    return await aiService.getCompletions(context, tab as Tab)
  } catch (error: any) {
    return { completion: [], error: error.message }
  }
})

ipcMain.handle('copilot:sign-in', async () => {
  try {
    return await copilotLsp.signIn()
  } catch (error: any) {
    return { success: false, user: null, error: error.message }
  }
})

ipcMain.handle('copilot:sign-out', async () => {
  try {
    await copilotLsp.signOut()
    return { success: true }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('copilot:status', async () => {
  try {
    return await copilotLsp.getStatus()
  } catch (error: any) {
    return {
      signedIn: false,
      user: null,
      kind: 'Error',
      busy: false,
      message: error.message,
    }
  }
})

ipcMain.handle('copilot:stop', async () => {
  await copilotLsp.stop()
  return { success: true }
})

ipcMain.handle('copilot:set-workspace', async (_event, folderPath: string | null) => {
  await copilotLsp.setWorkspaceFolder(folderPath)
})

ipcMain.handle('copilot:did-open', async (_event, doc) => {
  await copilotLsp.didOpen(doc)
})

ipcMain.handle('copilot:did-change', async (_event, params) => {
  await copilotLsp.didChange(params)
})

ipcMain.handle('copilot:did-focus', async (_event, uri: string | null) => {
  await copilotLsp.didFocus(uri)
})

ipcMain.handle('copilot:did-close', async (_event, uri: string) => {
  await copilotLsp.didClose(uri)
})

ipcMain.handle('copilot:inline-completion', async (_event, params) => {
  return await copilotLsp.getInlineCompletions(params)
})

ipcMain.on('copilot:cancel-inline-completion', (_event, requestId: string) => {
  copilotLsp.cancelInlineCompletion(requestId)
})

ipcMain.handle('copilot:did-show-completion', async (_event, item) => {
  await copilotLsp.didShowCompletion(item)
})

ipcMain.handle('copilot:accept-completion', async (_event, command) => {
  await copilotLsp.acceptCompletion(command)
})
