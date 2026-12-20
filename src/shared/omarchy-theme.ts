export const OMARCHY_THEME_ID = 'omarchy'

export type OmarchyThemeMode = 'dark' | 'light'

export type PrimaryPalette = Record<300 | 400 | 500 | 600 | 700, string>

export interface OmarchyThemeColors {
  mode: OmarchyThemeMode
  background: string
  foreground: string
  accent: string
  cursor: string
  selectionBackground: string
  selectionForeground: string
  muted: string
  darkBackground: string
  lighterBackground: string
  darkForeground: string
  lightForeground: string
  brightForeground: string
  red: string
  green: string
  yellow: string
  orange: string
  blue: string
  magenta: string
  cyan: string
  brightRed: string
  brightGreen: string
  brightYellow: string
  brightBlue: string
  brightMagenta: string
  brightCyan: string
}

export interface OmarchyMonacoThemeRule {
  token: string
  foreground?: string
  background?: string
  fontStyle?: string
}

export interface OmarchyMonacoThemeData {
  base: 'vs' | 'vs-dark'
  inherit: boolean
  rules: OmarchyMonacoThemeRule[]
  colors: Record<string, string>
}

export interface OmarchyThemeData {
  name: string | null
  mode: OmarchyThemeMode
  monacoTheme: OmarchyMonacoThemeData
  primaryPalette: PrimaryPalette
}

const HEX_SHORT_RE = /^#([0-9a-f]{3})$/i
const HEX_FULL_RE = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i
const TOML_ASSIGNMENT_RE = /^\s*([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/

export const normalizeHex = (value: string | undefined | null): string | null => {
  if (!value) return null
  const trimmed = value.trim()

  const shortMatch = HEX_SHORT_RE.exec(trimmed)
  if (shortMatch) {
    const expanded = shortMatch[1]
      .split('')
      .map(char => char + char)
      .join('')
    return `#${expanded.toLowerCase()}`
  }

  const fullMatch = HEX_FULL_RE.exec(trimmed)
  if (fullMatch) {
    return `#${fullMatch[1].toLowerCase()}`
  }

  return null
}

const parseRgb = (hex: string): [number, number, number] => {
  const int = parseInt(hex.slice(1, 7), 16)
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255]
}

const toHexByte = (value: number): string =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0')

export const mixHex = (startHex: string, endHex: string, ratio: number): string => {
  const t = Math.max(0, Math.min(1, ratio))
  const [sr, sg, sb] = parseRgb(startHex)
  const [er, eg, eb] = parseRgb(endHex)
  return `#${toHexByte(sr + (er - sr) * t)}${toHexByte(sg + (eg - sg) * t)}${toHexByte(sb + (eb - sb) * t)}`
}

const withAlpha = (hex: string, alphaHex: string): string => `${hex}${alphaHex}`

const stripHash = (hex: string): string => hex.slice(1)

const isLightHex = (hex: string): boolean => {
  const [r, g, b] = parseRgb(hex)
  return r + g + b > 382
}

const parseRawToml = (content: string): Record<string, string> => {
  const entries: Record<string, string> = {}
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('[')) {
      continue
    }
    const match = TOML_ASSIGNMENT_RE.exec(trimmed)
    if (!match) continue
    const key = match[1].toLowerCase()
    const value = (match[2] ?? match[3] ?? '').trim()
    if (value) {
      entries[key] = value
    }
  }
  return entries
}

const resolveMode = (raw: Record<string, string>, background: string, isLightModeFile: boolean): OmarchyThemeMode => {
  const declared = (raw.mode ?? raw.theme_type ?? '').toLowerCase()
  if (declared === 'light' || declared === 'dark') {
    return declared
  }
  if (isLightModeFile) {
    return 'light'
  }
  return isLightHex(background) ? 'light' : 'dark'
}

export const parseOmarchyColorsToml = (
  content: string,
  options: { isLightModeFile?: boolean } = {}
): OmarchyThemeColors | null => {
  const raw = parseRawToml(content)
  const hex = (...keys: string[]): string | null => {
    for (const key of keys) {
      const normalized = normalizeHex(raw[key])
      if (normalized) return normalized
    }
    return null
  }

  const background = hex('background', 'color0')
  const foreground = hex('foreground', 'color7')
  if (!background || !foreground) {
    return null
  }

  const mode = resolveMode(raw, background, Boolean(options.isLightModeFile))
  const neutralMixTarget = mode === 'light' ? '#000000' : '#ffffff'

  const red = hex('red', 'color1') ?? (mode === 'light' ? '#c93c37' : '#f7768e')
  const green = hex('green', 'color2') ?? (mode === 'light' ? '#2f8a39' : '#9ece6a')
  const yellow = hex('yellow', 'color3') ?? (mode === 'light' ? '#b07d14' : '#e0af68')
  const blue = hex('blue', 'color4') ?? (mode === 'light' ? '#1f6feb' : '#7aa2f7')
  const magenta = hex('magenta', 'purple', 'color5') ?? (mode === 'light' ? '#8250df' : '#bb9af7')
  const cyan = hex('cyan', 'color6') ?? (mode === 'light' ? '#1b7c83' : '#7dcfff')
  const orange = hex('orange') ?? yellow

  const brightRed = hex('bright_red', 'color9') ?? mixHex(red, neutralMixTarget, 0.2)
  const brightGreen = hex('bright_green', 'color10') ?? mixHex(green, neutralMixTarget, 0.2)
  const brightYellow = hex('bright_yellow', 'color11') ?? mixHex(yellow, neutralMixTarget, 0.2)
  const brightBlue = hex('bright_blue', 'color12') ?? mixHex(blue, neutralMixTarget, 0.2)
  const brightMagenta = hex('bright_magenta', 'bright_purple', 'color13') ?? mixHex(magenta, neutralMixTarget, 0.2)
  const brightCyan = hex('bright_cyan', 'color14') ?? mixHex(cyan, neutralMixTarget, 0.2)

  const accent = hex('accent') ?? blue
  const lightForeground = hex('light_foreground', 'color7') ?? foreground
  const brightForeground = hex('bright_foreground', 'color15') ?? foreground
  const darkForeground = hex('dark_foreground', 'color8') ?? mixHex(foreground, background, 0.45)
  const muted = hex('muted', 'color8', 'dark_foreground') ?? darkForeground
  const darkBackground = hex('dark_background') ?? mixHex(background, '#000000', mode === 'light' ? 0.05 : 0.25)
  const lighterBackground = hex('lighter_background', 'color0') ?? mixHex(background, foreground, 0.08)
  const cursor = hex('cursor') ?? brightForeground
  const selectionBackground =
    hex('selection_background', 'selection', 'color8') ?? mixHex(background, accent, mode === 'light' ? 0.22 : 0.3)
  const selectionForeground = hex('selection_foreground') ?? brightForeground

  return {
    mode,
    background,
    foreground,
    accent,
    cursor,
    selectionBackground,
    selectionForeground,
    muted,
    darkBackground,
    lighterBackground,
    darkForeground,
    lightForeground,
    brightForeground,
    red,
    green,
    yellow,
    orange,
    blue,
    magenta,
    cyan,
    brightRed,
    brightGreen,
    brightYellow,
    brightBlue,
    brightMagenta,
    brightCyan,
  }
}

export const buildPrimaryPalette = (accentHex: string): PrimaryPalette => ({
  300: mixHex(accentHex, '#ffffff', 0.45),
  400: mixHex(accentHex, '#ffffff', 0.25),
  500: accentHex,
  600: mixHex(accentHex, '#000000', 0.25),
  700: mixHex(accentHex, '#000000', 0.45),
})

export const buildOmarchyThemeData = (
  colors: OmarchyThemeColors,
  themeName: string | null = null
): OmarchyThemeData => {
  const isLight = colors.mode === 'light'
  const backgroundLight = mixHex(colors.background, colors.foreground, isLight ? 0.05 : 0.06)
  const border = mixHex(colors.background, colors.foreground, isLight ? 0.12 : 0.14)
  const selectionBg =
    colors.selectionBackground === colors.background
      ? mixHex(colors.background, colors.accent, isLight ? 0.22 : 0.3)
      : colors.selectionBackground
  const subtleGuide = mixHex(colors.background, colors.foreground, isLight ? 0.14 : 0.16)
  const activeGuide = mixHex(colors.background, colors.foreground, isLight ? 0.3 : 0.32)

  const rules: OmarchyMonacoThemeRule[] = [
    { token: '', foreground: stripHash(colors.foreground), background: stripHash(colors.background) },
    { token: 'comment', foreground: stripHash(colors.muted), fontStyle: 'italic' },
    { token: 'string', foreground: stripHash(colors.green) },
    { token: 'string.escape', foreground: stripHash(colors.cyan) },
    { token: 'string.escape.invalid', foreground: stripHash(colors.red) },
    { token: 'constant', foreground: stripHash(colors.orange) },
    { token: 'constant.numeric', foreground: stripHash(colors.orange) },
    { token: 'constant.language', foreground: stripHash(colors.orange) },
    { token: 'constant.character', foreground: stripHash(colors.orange) },
    { token: 'constant.character.escape', foreground: stripHash(colors.cyan) },
    { token: 'constant.character.escaped', foreground: stripHash(colors.cyan) },
    { token: 'constant.other', foreground: stripHash(colors.orange) },
    { token: 'number', foreground: stripHash(colors.orange) },
    { token: 'keyword', foreground: stripHash(colors.magenta) },
    { token: 'storage', foreground: stripHash(colors.magenta) },
    { token: 'storage.type', foreground: stripHash(colors.yellow), fontStyle: 'italic' },
    { token: 'identifier', foreground: stripHash(colors.foreground) },
    { token: 'variable', foreground: stripHash(colors.foreground) },
    { token: 'variable.predefined', foreground: stripHash(colors.cyan) },
    { token: 'variable.parameter', foreground: stripHash(colors.cyan), fontStyle: 'italic' },
    { token: 'variable.other.readwrite.instance', foreground: stripHash(colors.foreground) },
    { token: 'entity.name.function', foreground: stripHash(colors.blue) },
    { token: 'support.function', foreground: stripHash(colors.blue) },
    { token: 'entity.name.class', foreground: stripHash(colors.yellow) },
    { token: 'entity.other.inherited-class', foreground: stripHash(colors.yellow), fontStyle: 'italic' },
    { token: 'class', foreground: stripHash(colors.yellow) },
    { token: 'support.type', foreground: stripHash(colors.yellow), fontStyle: 'italic' },
    { token: 'support.class', foreground: stripHash(colors.yellow), fontStyle: 'italic' },
    { token: 'support.constant', foreground: stripHash(colors.brightCyan) },
    { token: 'entity.name.tag', foreground: stripHash(colors.red) },
    { token: 'tag', foreground: stripHash(colors.red) },
    { token: 'metatag', foreground: stripHash(colors.red) },
    { token: 'entity.other.attribute-name', foreground: stripHash(colors.yellow) },
    { token: 'attribute.name', foreground: stripHash(colors.yellow) },
    { token: 'attribute.value', foreground: stripHash(colors.green) },
    { token: 'key', foreground: stripHash(colors.blue) },
    { token: 'delimiter', foreground: stripHash(colors.lightForeground) },
    { token: 'bracket', foreground: stripHash(colors.lightForeground) },
    { token: 'comma', foreground: stripHash(colors.muted) },
    { token: 'invalid', foreground: stripHash(colors.background), background: stripHash(colors.red) },
    { token: 'invalid.deprecated', foreground: stripHash(colors.background), background: stripHash(colors.yellow) },
    { token: 'message.error', foreground: stripHash(colors.red) },
    { token: 'markup.deleted', foreground: stripHash(colors.red) },
    { token: 'markup.inserted', foreground: stripHash(colors.green) },
    { token: 'markup.changed', foreground: stripHash(colors.yellow) },
  ]

  const monacoColors: Record<string, string> = {
    'foreground': colors.foreground,
    'background': colors.background,
    backgroundLight,
    border,
    'editor.foreground': colors.foreground,
    'editor.background': colors.background,
    'editor.selectionBackground': selectionBg,
    'editor.inactiveSelectionBackground': withAlpha(selectionBg, '80'),
    'editor.lineHighlightBackground': backgroundLight,
    'editorCursor.foreground': colors.cursor,
    'editorWhitespace.foreground': subtleGuide,
    'editorIndentGuide.background': subtleGuide,
    'editorIndentGuide.activeBackground': activeGuide,
    'editor.selectionHighlightBorder': border,
    'editorLineNumber.foreground': colors.muted,
    'editorLineNumber.activeForeground': colors.accent,
    'editorWidget.background': backgroundLight,
    'editorWidget.border': border,
    'editorSuggestWidget.background': backgroundLight,
    'editorSuggestWidget.border': border,
    'editorSuggestWidget.selectedBackground': selectionBg,
    'editorHoverWidget.background': backgroundLight,
    'editorHoverWidget.border': border,
    'editorGutter.background': colors.background,
    'editorBracketHighlight.foreground1': colors.accent,
    'editorBracketHighlight.foreground2': colors.yellow,
    'editorBracketHighlight.foreground3': colors.cyan,
    'editorBracketHighlight.foreground4': colors.green,
    'editorBracketHighlight.foreground5': colors.blue,
    'editorBracketHighlight.foreground6': colors.magenta,
    'editorBracketHighlight.unexpectedBracket.foreground': colors.red,
    'scrollbarSlider.background': withAlpha(colors.muted, '40'),
    'scrollbarSlider.hoverBackground': withAlpha(colors.muted, '70'),
    'scrollbarSlider.activeBackground': withAlpha(colors.accent, '80'),
    'minimap.background': colors.background,
  }

  return {
    name: themeName ? themeName.trim() || null : null,
    mode: colors.mode,
    monacoTheme: {
      base: isLight ? 'vs' : 'vs-dark',
      inherit: true,
      rules,
      colors: monacoColors,
    },
    primaryPalette: buildPrimaryPalette(colors.accent),
  }
}
