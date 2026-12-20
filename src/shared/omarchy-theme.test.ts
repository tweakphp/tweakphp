import { describe, expect, it } from 'vitest'
import {
  buildOmarchyThemeData,
  buildPrimaryPalette,
  mixHex,
  normalizeHex,
  parseOmarchyColorsToml,
} from './omarchy-theme'

describe('omarchy theme parser and mapper', () => {
  it('normalizes 3, 6, and 8 digit hex strings and rejects invalid values', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc')
    expect(normalizeHex('#1A1B26')).toBe('#1a1b26')
    expect(normalizeHex('#1A1B26CC')).toBe('#1a1b26')
    expect(normalizeHex('rgba(255, 255, 255, 1)')).toBeNull()
    expect(normalizeHex('dark')).toBeNull()
    expect(normalizeHex('')).toBeNull()
  })

  it('mixes hex colors linearly', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('parses modern semantic Omarchy colors.toml files', () => {
    const toml = `
# Tokyo Night
mode = "dark"
accent = "#7aa2f7"
selection = "#292e42"
muted = "#414868"
background = "#1a1b26"
foreground = "#a9b1d6"
red = "#f7768e"
green = "#9ece6a"
yellow = "#e0af68"
orange = "#eb927b"
blue = "#7aa2f7"
magenta = "#ad8ee6"
cyan = "#449dab"
`
    const parsed = parseOmarchyColorsToml(toml)
    expect(parsed).not.toBeNull()
    expect(parsed?.mode).toBe('dark')
    expect(parsed?.background).toBe('#1a1b26')
    expect(parsed?.foreground).toBe('#a9b1d6')
    expect(parsed?.accent).toBe('#7aa2f7')
    expect(parsed?.selectionBackground).toBe('#292e42')
    expect(parsed?.muted).toBe('#414868')
    expect(parsed?.green).toBe('#9ece6a')
  })

  it('parses legacy ANSI color0..color15 Omarchy themes and detects mode', () => {
    const toml = `
accent = "#BE3F50"
cursor = "#ff7f41"
foreground = "#14B9B5"
background = "#0e091d"
selection_foreground = "#0e091d"
selection_background = "#14B9B5"

color0 = "#000000"
color1 = "#c8e967"
color2 = "#E20342"
color3 = "#7cd699"
color4 = "#BE3F50"
color5 = "#9147a8"
color6 = "#FF7F41"
color7 = "#A60234"
color8 = "#c53253"
`
    const parsed = parseOmarchyColorsToml(toml)
    expect(parsed).not.toBeNull()
    expect(parsed?.mode).toBe('dark')
    expect(parsed?.red).toBe('#c8e967')
    expect(parsed?.green).toBe('#e20342')
    expect(parsed?.blue).toBe('#be3f50')
    expect(parsed?.magenta).toBe('#9147a8')
    expect(parsed?.cyan).toBe('#ff7f41')
    expect(parsed?.muted).toBe('#c53253')
    expect(parsed?.cursor).toBe('#ff7f41')
  })

  it('detects light mode from explicit mode, light.mode file, or luminance', () => {
    const minimalLight = `
background = "#fffcf0"
foreground = "#100f0f"
accent = "#205ea6"
`
    expect(parseOmarchyColorsToml(minimalLight)?.mode).toBe('light')

    const withLightModeFile = `
background = "#1a1b26"
foreground = "#c0caf5"
`
    expect(parseOmarchyColorsToml(withLightModeFile, { isLightModeFile: true })?.mode).toBe('light')
  })

  it('returns null when background or foreground is missing', () => {
    expect(parseOmarchyColorsToml('accent = "#7aa2f7"')).toBeNull()
    expect(parseOmarchyColorsToml('')).toBeNull()
  })

  it('builds a complete Monaco theme and primary accent palette for dark and light themes', () => {
    const darkColors = parseOmarchyColorsToml(`
mode = "dark"
accent = "#d4bd99"
background = "#1c1b19"
foreground = "#f0e4c5"
selection = "#45413a"
muted = "#8e8373"
green = "#a89984"
`)!
    const darkTheme = buildOmarchyThemeData(darkColors, 'mechanoonna')

    expect(darkTheme.name).toBe('mechanoonna')
    expect(darkTheme.mode).toBe('dark')
    expect(darkTheme.monacoTheme.base).toBe('vs-dark')
    expect(darkTheme.monacoTheme.colors.background).toBe('#1c1b19')
    expect(darkTheme.monacoTheme.colors.foreground).toBe('#f0e4c5')
    expect(darkTheme.monacoTheme.colors.backgroundLight).not.toBe('#1c1b19')
    expect(darkTheme.monacoTheme.colors.border).not.toBe('#1c1b19')
    expect(darkTheme.monacoTheme.colors['editor.background']).toBe('#1c1b19')
    expect(darkTheme.monacoTheme.rules.every(rule => !rule.foreground?.startsWith('#'))).toBe(true)
    expect(darkTheme.primaryPalette[500]).toBe('#d4bd99')
    expect(Object.keys(darkTheme.primaryPalette)).toEqual(['300', '400', '500', '600', '700'])

    const lightColors = parseOmarchyColorsToml(`
mode = "light"
accent = "#205ea6"
background = "#fffcf0"
foreground = "#100f0f"
`)!
    const lightTheme = buildOmarchyThemeData(lightColors, 'flexoki-light')

    expect(lightTheme.monacoTheme.base).toBe('vs')
    expect(lightTheme.primaryPalette).toEqual(buildPrimaryPalette('#205ea6'))
  })
})
