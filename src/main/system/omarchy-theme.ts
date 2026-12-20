import * as fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import { buildOmarchyThemeData, OmarchyThemeData, parseOmarchyColorsToml } from '../../shared/omarchy-theme'

export interface OmarchyThemeLoaderOptions {
  platform?: NodeJS.Platform
  homeDir?: string
  env?: NodeJS.ProcessEnv
  debounceMs?: number
}

const DEFAULT_DEBOUNCE_MS = 100

export const getOmarchyCurrentDirs = (
  homeDir: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env
): string[] => {
  const stateHome = env.XDG_STATE_HOME || path.join(homeDir, '.local', 'state')
  const configHome = env.XDG_CONFIG_HOME || path.join(homeDir, '.config')
  return Array.from(new Set([path.join(stateHome, 'omarchy', 'current'), path.join(configHome, 'omarchy', 'current')]))
}

const readThemeName = (currentDir: string, themeDir: string): string | null => {
  try {
    const raw = fs.readFileSync(path.join(currentDir, 'theme.name'), 'utf8').trim()
    if (raw) return raw
  } catch {
    // Legacy Omarchy versions may symlink `current/theme` directly to the theme folder.
  }

  try {
    const stats = fs.lstatSync(themeDir)
    if (stats.isSymbolicLink()) {
      const targetName = path.basename(fs.realpathSync(themeDir))
      if (targetName && targetName !== 'theme') {
        return targetName
      }
    }
  } catch {
    // Ignore unreadable symlink targets.
  }

  return null
}

const readThemeFromCurrentDir = (currentDir: string): OmarchyThemeData | null => {
  const themeDir = path.join(currentDir, 'theme')
  const colorsPath = path.join(themeDir, 'colors.toml')

  let content: string
  try {
    content = fs.readFileSync(colorsPath, 'utf8')
  } catch {
    return null
  }

  const isLightModeFile = fs.existsSync(path.join(themeDir, 'light.mode'))
  const parsed = parseOmarchyColorsToml(content, { isLightModeFile })
  if (!parsed) {
    return null
  }

  return buildOmarchyThemeData(parsed, readThemeName(currentDir, themeDir))
}

export const createOmarchyThemeService = (options: OmarchyThemeLoaderOptions = {}) => {
  const platform = options.platform ?? process.platform
  const homeDir = options.homeDir ?? os.homedir()
  const env = options.env ?? process.env
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS

  const currentDirs = getOmarchyCurrentDirs(homeDir, env)
  const parentWatchers = new Map<string, fs.FSWatcher>()
  const themeWatchers = new Map<string, { watcher: fs.FSWatcher; ino: number }>()
  let debounceTimer: NodeJS.Timeout | null = null
  let lastSerialized: string | null = null

  const getCurrentTheme = (): OmarchyThemeData | null => {
    if (platform !== 'linux') return null

    for (const currentDir of currentDirs) {
      const theme = readThemeFromCurrentDir(currentDir)
      if (theme) {
        return theme
      }
    }
    return null
  }

  const closeThemeWatcher = (themeDir: string) => {
    const existing = themeWatchers.get(themeDir)
    if (existing) {
      existing.watcher.close()
      themeWatchers.delete(themeDir)
    }
  }

  const syncThemeDirWatcher = (currentDir: string, onEvent: () => void) => {
    const themeDir = path.join(currentDir, 'theme')
    let ino: number
    try {
      ino = fs.statSync(themeDir).ino
    } catch {
      closeThemeWatcher(themeDir)
      return
    }

    const existing = themeWatchers.get(themeDir)
    if (existing && existing.ino === ino) {
      return
    }

    closeThemeWatcher(themeDir)
    try {
      const watcher = fs.watch(themeDir, onEvent)
      watcher.on('error', () => closeThemeWatcher(themeDir))
      themeWatchers.set(themeDir, { watcher, ino })
    } catch {
      // Directory may have been swapped concurrently; the parent watcher will trigger a retry.
    }
  }

  const stop = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    for (const watcher of parentWatchers.values()) {
      watcher.close()
    }
    parentWatchers.clear()
    for (const { watcher } of themeWatchers.values()) {
      watcher.close()
    }
    themeWatchers.clear()
  }

  const startWatching = (onChange: (theme: OmarchyThemeData) => void) => {
    stop()
    if (platform !== 'linux') return

    const initial = getCurrentTheme()
    lastSerialized = initial ? JSON.stringify(initial) : null

    const scheduleReload = () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer)
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        for (const currentDir of currentDirs) {
          syncThemeDirWatcher(currentDir, scheduleReload)
        }
        const next = getCurrentTheme()
        if (!next) return
        const serialized = JSON.stringify(next)
        if (serialized !== lastSerialized) {
          lastSerialized = serialized
          onChange(next)
        }
      }, debounceMs)
    }

    // Watch `current/` rather than `colors.toml` directly because Omarchy swaps
    // `current/theme` via `rm -rf` + `mv`, replacing the directory inode.
    for (const currentDir of currentDirs) {
      if (!fs.existsSync(currentDir)) continue
      try {
        const watcher = fs.watch(currentDir, scheduleReload)
        watcher.on('error', () => {
          watcher.close()
          parentWatchers.delete(currentDir)
        })
        parentWatchers.set(currentDir, watcher)
        syncThemeDirWatcher(currentDir, scheduleReload)
      } catch {
        // Ignore unwatcheable directories.
      }
    }
  }

  return {
    getCurrentTheme,
    startWatching,
    stop,
  }
}

const defaultService = createOmarchyThemeService()

export const getCurrentTheme = (): OmarchyThemeData | null => defaultService.getCurrentTheme()

export const init = async (getWindow: () => BrowserWindow | undefined) => {
  defaultService.startWatching(theme => {
    const win = getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('omarchy-theme.updated', theme)
    }
  })
}

export const stop = () => {
  defaultService.stop()
}
