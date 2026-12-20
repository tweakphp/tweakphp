import * as fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createOmarchyThemeService } from './omarchy-theme'
import type { OmarchyThemeData } from '../../shared/omarchy-theme'

const tempDirs: string[] = []

const makeTempHome = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tweakphp-omarchy-test-'))
  tempDirs.push(dir)
  return dir
}

const writeTheme = (baseDir: string, colorsToml: string, themeName?: string) => {
  const themeDir = path.join(baseDir, 'theme')
  fs.mkdirSync(themeDir, { recursive: true })
  fs.writeFileSync(path.join(themeDir, 'colors.toml'), colorsToml)
  if (themeName !== undefined) {
    fs.writeFileSync(path.join(baseDir, 'theme.name'), `${themeName}\n`)
  }
}

describe('omarchy theme main service', () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('returns null on non-linux platforms', () => {
    const homeDir = makeTempHome()
    const currentDir = path.join(homeDir, '.local', 'state', 'omarchy', 'current')
    writeTheme(
      currentDir,
      `
background = "#1a1b26"
foreground = "#a9b1d6"
accent = "#7aa2f7"
`,
      'tokyo-night'
    )

    const macService = createOmarchyThemeService({ platform: 'darwin', homeDir, env: {} })
    const winService = createOmarchyThemeService({ platform: 'win32', homeDir, env: {} })

    expect(macService.getCurrentTheme()).toBeNull()
    expect(winService.getCurrentTheme()).toBeNull()
  })

  it('reads Omarchy theme from XDG state directory and prefers it over legacy config dir', () => {
    const homeDir = makeTempHome()
    const stateCurrent = path.join(homeDir, '.local', 'state', 'omarchy', 'current')
    const configCurrent = path.join(homeDir, '.config', 'omarchy', 'current')

    writeTheme(
      stateCurrent,
      `
mode = "dark"
background = "#1c1b19"
foreground = "#f0e4c5"
accent = "#d4bd99"
`,
      'mechanoonna'
    )
    writeTheme(
      configCurrent,
      `
mode = "dark"
background = "#282828"
foreground = "#d4be98"
accent = "#7daea3"
`,
      'gruvbox'
    )

    const service = createOmarchyThemeService({ platform: 'linux', homeDir, env: {} })
    const theme = service.getCurrentTheme()

    expect(theme).not.toBeNull()
    expect(theme?.name).toBe('mechanoonna')
    expect(theme?.monacoTheme.colors.background).toBe('#1c1b19')
    expect(theme?.primaryPalette[500]).toBe('#d4bd99')
  })

  it('falls back to legacy ~/.config/omarchy/current/theme/colors.toml', () => {
    const homeDir = makeTempHome()
    const configCurrent = path.join(homeDir, '.config', 'omarchy', 'current')

    writeTheme(
      configCurrent,
      `
background = "#282828"
foreground = "#d4be98"
accent = "#7daea3"
`
    )

    const service = createOmarchyThemeService({ platform: 'linux', homeDir, env: {} })
    const theme = service.getCurrentTheme()

    expect(theme).not.toBeNull()
    expect(theme?.monacoTheme.colors.background).toBe('#282828')
    expect(theme?.primaryPalette[500]).toBe('#7daea3')
  })

  it('notifies subscribers when Omarchy swaps the theme directory atomically', async () => {
    const homeDir = makeTempHome()
    const currentDir = path.join(homeDir, '.local', 'state', 'omarchy', 'current')
    writeTheme(
      currentDir,
      `
mode = "dark"
background = "#1a1b26"
foreground = "#a9b1d6"
accent = "#7aa2f7"
`,
      'tokyo-night'
    )

    const service = createOmarchyThemeService({ platform: 'linux', homeDir, env: {}, debounceMs: 25 })
    const received: OmarchyThemeData[] = []

    const nextUpdate = new Promise<OmarchyThemeData>(resolve => {
      service.startWatching(theme => {
        received.push(theme)
        resolve(theme)
      })
    })

    try {
      // Simulate Omarchy's atomic swap: stage in next-theme, rm -rf theme, mv next-theme theme
      const nextDir = path.join(currentDir, 'next-theme')
      fs.mkdirSync(nextDir, { recursive: true })
      fs.writeFileSync(
        path.join(nextDir, 'colors.toml'),
        `
mode = "light"
background = "#fffcf0"
foreground = "#100f0f"
accent = "#205ea6"
`
      )
      fs.rmSync(path.join(currentDir, 'theme'), { recursive: true, force: true })
      fs.renameSync(nextDir, path.join(currentDir, 'theme'))
      fs.writeFileSync(path.join(currentDir, 'theme.name'), 'flexoki-light\n')

      const updated = await nextUpdate
      expect(updated.name).toBe('flexoki-light')
      expect(updated.mode).toBe('light')
      expect(updated.monacoTheme.base).toBe('vs')
      expect(updated.monacoTheme.colors.background).toBe('#fffcf0')
      expect(received).toHaveLength(1)
    } finally {
      service.stop()
    }
  })
})
