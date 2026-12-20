import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { Settings } from '../../types/settings.type.ts'
import { OMARCHY_THEME_ID, OmarchyThemeData } from '../../shared/omarchy-theme'
import { themeNames, themeColors } from '../themes'
import { applyPrimaryColors, clearDynamicPrimaryPalette, setDynamicPrimaryPalette } from '../theme-primary-colors'

export const useSettingsStore = defineStore('settings', () => {
  const omarchyTheme = ref<OmarchyThemeData | null>(null)
  const themes = computed(() => (omarchyTheme.value ? [...themeNames, OMARCHY_THEME_ID] : [...themeNames]))
  const omarchyThemeName = computed(() => omarchyTheme.value?.name ?? null)

  let defaultSettings: Settings = {
    version: '',
    laravelPath: '',
    php: '',
    theme: 'dracula',
    editorFontSize: 15,
    editorWordWrap: 'on',
    editorLineNumbers: 'on',
    editorIndentGuides: 'on',
    outputFontSize: 15,
    outputWordWrap: 'on',
    outputLineNumbers: 'on',
    outputIndentGuides: 'on',
    layout: 'vertical',
    outputMode: 'output',
    languageServer: 'intelephense',
    vimMode: 'off',
    stackedDump: 'extended',
    windowWidth: 1100,
    windowHeight: 700,
    intelephenseLicenseKey: '',
    aiStatus: false,
    aiProvider: 'openrouter',
    aiModelId: '',
    aiApiKey: '',
    aiPromptTemplateGenerateCodeFromComment: '',
    aiPromptTemplateCompleteComment: '',
    aiPromptTemplateCompleteCode: '',
    mcpEnabled: false,
    mcpPort: 3000,
    streaming: true,
    queryLog: false,
    dockerKubectlExecutionTimeoutSeconds: 60,
  }

  const settings = ref<Settings>(defaultSettings)

  // Keep the app-wide `primary` color in sync with the selected editor theme.
  applyPrimaryColors(settings.value.theme)
  watch(
    () => settings.value.theme,
    theme => {
      applyPrimaryColors(theme)
    }
  )

  const colors = computed(() => {
    if (settings.value.theme === OMARCHY_THEME_ID && omarchyTheme.value) {
      return omarchyTheme.value.monacoTheme.colors
    }
    return themeColors[settings.value.theme as keyof typeof themeColors] ?? themeColors[defaultSettings.theme]
  })

  const setOmarchyTheme = (data: OmarchyThemeData | null) => {
    omarchyTheme.value = data
    if (data) {
      setDynamicPrimaryPalette(OMARCHY_THEME_ID, data.primaryPalette)
      if (settings.value.theme === OMARCHY_THEME_ID) {
        applyPrimaryColors(OMARCHY_THEME_ID)
      }
    } else {
      clearDynamicPrimaryPalette(OMARCHY_THEME_ID)
    }
  }

  const setSettings = (s: any) => {
    const merged: Settings = { ...defaultSettings, ...s }
    // A persisted theme may no longer exist in this build (removed or renamed
    // themes): fall back to the default instead of leaving `colors` undefined.
    if (!themes.value.includes(merged.theme)) {
      merged.theme = defaultSettings.theme
    }
    settings.value = merged
  }

  const update = () => {
    window.ipcRenderer.send('settings.store', {
      ...settings.value,
    })
  }

  return { settings, themes, omarchyTheme, omarchyThemeName, setOmarchyTheme, setSettings, update, colors }
})
