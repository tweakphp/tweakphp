import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSettingsStore } from './settings'
import { buildOmarchyThemeData, OMARCHY_THEME_ID, parseOmarchyColorsToml } from '../../shared/omarchy-theme'
import { primaryPaletteForTheme } from '../theme-primary-colors'

const { themeNames, themeColors } = vi.hoisted(() => {
  const themeNames = ['dracula', 'nord']
  const themeColors: Record<string, Record<string, string>> = {
    dracula: { foreground: '#f8f8f2', background: '#282a36', border: '#44475a' },
    nord: { foreground: '#d8dee9', background: '#2e3440', border: '#4c566a' },
  }
  return { themeNames, themeColors }
})

vi.mock('../themes', () => ({
  themeNames,
  themeColors,
}))

vi.stubGlobal('window', { ipcRenderer: { send: vi.fn() } })

describe('settings store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('keeps a valid persisted theme', () => {
    const store = useSettingsStore()

    store.setSettings({ theme: 'nord' })

    expect(store.settings.theme).toBe('nord')
    expect(store.colors.foreground).toBe(themeColors.nord.foreground)
  })

  it('falls back to the default theme when the persisted theme no longer exists', () => {
    const store = useSettingsStore()

    store.setSettings({ theme: 'ultra-dark' })

    expect(store.settings.theme).toBe('dracula')
    expect(store.colors.foreground).toBe(themeColors.dracula.foreground)
  })

  it('falls back to the default theme when the persisted settings have no theme', () => {
    const store = useSettingsStore()

    store.setSettings({})

    expect(store.settings.theme).toBe('dracula')
    expect(store.colors.background).toBe(themeColors.dracula.background)
  })

  it('fills missing fields with defaults', () => {
    const store = useSettingsStore()

    store.setSettings({ theme: 'nord', streaming: false })

    expect(store.settings.streaming).toBe(false)
    expect(store.settings.editorFontSize).toBe(15)
    expect(store.colors.foreground).toBe(themeColors.nord.foreground)
  })

  it('exposes defined colors even before any settings are loaded', () => {
    const store = useSettingsStore()

    expect(store.colors.foreground).toBe(themeColors.dracula.foreground)
  })

  it('exposes omarchy theme when provided and updates colors live on changes', () => {
    const store = useSettingsStore()

    expect(store.themes).not.toContain(OMARCHY_THEME_ID)

    const initial = buildOmarchyThemeData(
      parseOmarchyColorsToml(`
mode = "dark"
background = "#1c1b19"
foreground = "#f0e4c5"
accent = "#d4bd99"
`)!,
      'mechanoonna'
    )
    store.setOmarchyTheme(initial)
    store.setSettings({ theme: OMARCHY_THEME_ID })

    expect(store.themes).toContain(OMARCHY_THEME_ID)
    expect(store.omarchyThemeName).toBe('mechanoonna')
    expect(store.settings.theme).toBe(OMARCHY_THEME_ID)
    expect(store.colors.background).toBe('#1c1b19')
    expect(primaryPaletteForTheme(OMARCHY_THEME_ID)[500]).toBe('#d4bd99')

    const updated = buildOmarchyThemeData(
      parseOmarchyColorsToml(`
mode = "light"
background = "#fffcf0"
foreground = "#100f0f"
accent = "#205ea6"
`)!,
      'flexoki-light'
    )
    store.setOmarchyTheme(updated)

    expect(store.omarchyThemeName).toBe('flexoki-light')
    expect(store.colors.background).toBe('#fffcf0')
    expect(store.colors.foreground).toBe('#100f0f')
    expect(primaryPaletteForTheme(OMARCHY_THEME_ID)[500]).toBe('#205ea6')

    store.setOmarchyTheme(null)
  })

  it('falls back to default theme if omarchy is persisted but unavailable', () => {
    const store = useSettingsStore()

    store.setSettings({ theme: OMARCHY_THEME_ID })

    expect(store.settings.theme).toBe('dracula')
  })
})
