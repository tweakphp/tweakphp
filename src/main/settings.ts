import path from 'path'
import * as fs from 'node:fs'
import * as lsp from './lsp/index'
import { app, ipcMain } from 'electron'
import { Settings, LanguageServer } from '../types/settings.type'
import type { AiProviderConfigs, AiSdkProviderId } from '../types/ai/provider.type'
import os from 'os'
import { isWindows } from './system/platform.ts'
import { exec } from 'child_process'
import { resolveOutputMode } from './utils/output-mode'
import { detectWslPhpPathsInDistro } from './utils/wsl-php'

const homeDir = os.homedir()

export const settingsDir = app.isPackaged ? path.join(homeDir, '.tweakphp') : path.join(homeDir, '.tweakphp_dev')

if (!fs.existsSync(settingsDir)) {
  fs.mkdirSync(settingsDir, { recursive: true })
}
const laravelPath = path.join(settingsDir, 'laravel')
export const settingsPath = path.join(settingsDir, 'settings.json')
const DEFAULT_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS = 60
const MIN_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS = 1
const MAX_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS = 3600

export const normalizeDockerKubectlExecutionTimeoutSeconds = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS

  return Math.min(
    MAX_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS,
    Math.max(MIN_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS, Math.round(parsed))
  )
}

export const normalizeLanguageServer = (value: unknown): LanguageServer => {
  return value === 'phpantom' ? 'phpantom' : 'intelephense'
}

const AI_SDK_PROVIDER_SET = new Set<AiSdkProviderId>(['openai', 'anthropic', 'google', 'openai-compatible'])

export const normalizeAiProvider = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value || value === 'openrouter') {
    return null
  }
  return value
}

export const normalizeAiProviderConfigs = (
  value: unknown,
  legacy?: {
    aiProvider?: string | null
    aiApiKey?: string | null
    aiModelId?: string | null
    aiBaseUrl?: string | null
  }
): AiProviderConfigs => {
  const configs: AiProviderConfigs = {}

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!AI_SDK_PROVIDER_SET.has(key as AiSdkProviderId)) continue
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
      const record = entry as Record<string, unknown>
      configs[key as AiSdkProviderId] = {
        apiKey: typeof record.apiKey === 'string' && record.apiKey ? record.apiKey : null,
        modelId: typeof record.modelId === 'string' && record.modelId ? record.modelId : null,
        baseUrl: typeof record.baseUrl === 'string' && record.baseUrl ? record.baseUrl : null,
      }
    }
  }

  const activeProvider = legacy?.aiProvider as AiSdkProviderId | null | undefined
  if (activeProvider && AI_SDK_PROVIDER_SET.has(activeProvider) && !configs[activeProvider]) {
    if (legacy?.aiApiKey || legacy?.aiModelId || legacy?.aiBaseUrl) {
      configs[activeProvider] = {
        apiKey: legacy.aiApiKey || null,
        modelId: legacy.aiModelId || null,
        baseUrl: legacy.aiBaseUrl || null,
      }
    }
  }

  return configs
}

const defaultSettings: Settings = {
  version: app.getVersion(),
  laravelPath: laravelPath,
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
  intelephenseLicenseKey: '' as any,
  aiStatus: false,
  aiProvider: null,
  aiModelId: null,
  aiApiKey: null,
  aiBaseUrl: null,
  aiProviderConfigs: {},
  aiPromptTemplateGenerateCodeFromComment: '',
  aiPromptTemplateCompleteComment: '',
  aiPromptTemplateCompleteCode: '',
  mcpEnabled: false,
  mcpPort: 3000,
  streaming: true,
  queryLog: false,
  dockerKubectlExecutionTimeoutSeconds: DEFAULT_DOCKER_KUBECTL_EXECUTION_TIMEOUT_SECONDS,
}

export const init = async () => {
  ipcMain.on('settings.store', async (_event: any, data: Settings) => {
    data.php = handlePhpExecutable(_event, data.php)
    setSettings(data)
    await lsp.init()
  })

  ipcMain.handle('settings.detect-php', async () => detectPhpPaths())

  // Awaitable variant used where callers need confirmation the write completed
  ipcMain.handle('settings.save', async (_event: any, data: Settings) => {
    data.php = handlePhpExecutable(_event, data.php)
    setSettings(data)
    await lsp.init()
  })
}

const handlePhpExecutable = (_event: any, phpPath: string) => {
  try {
    if (fs.existsSync(phpPath) && fs.lstatSync(phpPath).isDirectory()) {
      const phpExecutable = isWindows() ? 'php.exe' : 'php'
      let potentialPath = path.join(phpPath, phpExecutable)

      if (fs.existsSync(potentialPath)) {
        phpPath = potentialPath
        _event.sender.send('settings.php-located', potentialPath)
      }
    }
  } catch (err) {
    // Ignore errors as path may no longer exist or has been changed etc..
  }
  return phpPath
}

const isPlainObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const backupCorruptedSettings = () => {
  try {
    if (fs.existsSync(settingsPath)) {
      fs.renameSync(settingsPath, `${settingsPath}.corrupt`)
    }
  } catch (err) {
    console.error('Failed to back up corrupted settings.json:', err)
  }
}

export const setSettings = (data: Settings) => {
  data.dockerKubectlExecutionTimeoutSeconds = normalizeDockerKubectlExecutionTimeoutSeconds(
    data.dockerKubectlExecutionTimeoutSeconds
  )
  // Write atomically via a temp file in the same directory so interrupted writes do not leave a NUL-filled settings.json.
  const tmpPath = `${settingsPath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data))
    fs.renameSync(tmpPath, settingsPath)
  } catch (error) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath)
      }
    } catch {
      // Best-effort cleanup
    }
    throw error
  }
}

export const getSettings = () => {
  let settingsRaw: string = ''
  let settings: Settings

  if (fs.existsSync(settingsPath)) {
    settingsRaw = fs.readFileSync(settingsPath).toString()
  }

  let settingsJson: Record<string, any> | null = null
  let shouldResetCorrupted = false

  if (settingsRaw.trim()) {
    try {
      const parsed: unknown = JSON.parse(settingsRaw)
      if (isPlainObject(parsed)) {
        settingsJson = parsed
      } else {
        console.error('Invalid settings.json content: expected a JSON object, resetting to defaults.')
        shouldResetCorrupted = true
      }
    } catch (error) {
      console.error('Failed to parse settings.json, resetting to defaults:', error)
      shouldResetCorrupted = true
    }
  } else if (fs.existsSync(settingsPath)) {
    console.error('settings.json is empty, resetting to defaults.')
    shouldResetCorrupted = true
  }

  if (settingsJson) {
    const editorFontSize = settingsJson.editorFontSize || defaultSettings.editorFontSize
    const editorWordWrap = settingsJson.editorWordWrap || defaultSettings.editorWordWrap
    const editorLineNumbers = settingsJson.editorLineNumbers || defaultSettings.editorLineNumbers
    const editorIndentGuides = settingsJson.editorIndentGuides || defaultSettings.editorIndentGuides
    settings = {
      version: defaultSettings.version,
      laravelPath: defaultSettings.laravelPath,
      php: settingsJson.php || defaultSettings.php,
      theme: settingsJson.theme || defaultSettings.theme,
      editorFontSize,
      editorWordWrap,
      editorLineNumbers,
      editorIndentGuides,
      outputFontSize: settingsJson.outputFontSize || editorFontSize,
      outputWordWrap: settingsJson.outputWordWrap || editorWordWrap,
      outputLineNumbers: settingsJson.outputLineNumbers || editorLineNumbers,
      outputIndentGuides: settingsJson.outputIndentGuides || editorIndentGuides,
      layout: settingsJson.layout || defaultSettings.layout,
      outputMode: resolveOutputMode(settingsJson),
      languageServer: normalizeLanguageServer(settingsJson.languageServer),
      vimMode: settingsJson.vimMode || defaultSettings.vimMode,
      stackedDump: settingsJson.stackedDump || defaultSettings.stackedDump,
      windowWidth: settingsJson.windowWidth || defaultSettings.windowWidth,
      windowHeight: settingsJson.windowHeight || defaultSettings.windowHeight,
      intelephenseLicenseKey: settingsJson.intelephenseLicenseKey || '',
      aiStatus: settingsJson.aiStatus || defaultSettings.aiStatus,
      aiProvider: normalizeAiProvider(settingsJson.aiProvider),
      aiModelId: settingsJson.aiModelId || null,
      aiApiKey: settingsJson.aiApiKey || null,
      aiBaseUrl: settingsJson.aiBaseUrl || null,
      aiProviderConfigs: normalizeAiProviderConfigs(settingsJson.aiProviderConfigs, {
        aiProvider: normalizeAiProvider(settingsJson.aiProvider),
        aiApiKey: settingsJson.aiApiKey || null,
        aiModelId: settingsJson.aiModelId || null,
        aiBaseUrl: settingsJson.aiBaseUrl || null,
      }),
      aiPromptTemplateGenerateCodeFromComment:
        settingsJson.aiPromptTemplateGenerateCodeFromComment !== undefined
          ? settingsJson.aiPromptTemplateGenerateCodeFromComment
          : '',
      aiPromptTemplateCompleteComment:
        settingsJson.aiPromptTemplateCompleteComment !== undefined ? settingsJson.aiPromptTemplateCompleteComment : '',
      aiPromptTemplateCompleteCode:
        settingsJson.aiPromptTemplateCompleteCode !== undefined ? settingsJson.aiPromptTemplateCompleteCode : '',
      mcpEnabled: settingsJson.mcpEnabled ?? defaultSettings.mcpEnabled,
      mcpPort: settingsJson.mcpPort || defaultSettings.mcpPort,
      streaming: settingsJson.streaming !== undefined ? settingsJson.streaming : defaultSettings.streaming,
      queryLog: settingsJson.queryLog !== undefined ? settingsJson.queryLog : defaultSettings.queryLog,
      dockerKubectlExecutionTimeoutSeconds: normalizeDockerKubectlExecutionTimeoutSeconds(
        settingsJson.dockerKubectlExecutionTimeoutSeconds
      ),
    }
    if (
      settingsJson.version !== defaultSettings.version ||
      settingsJson.laravelPath !== defaultSettings.laravelPath ||
      settingsJson.dockerKubectlExecutionTimeoutSeconds !== settings.dockerKubectlExecutionTimeoutSeconds ||
      settingsJson.aiProvider === 'openrouter'
    ) {
      setSettings(settings)
    }
  } else {
    if (shouldResetCorrupted) {
      backupCorruptedSettings()
    }
    settings = { ...defaultSettings }
    setSettings(settings)
  }

  return settings
}

const runDetectionCommand = (command: string, encoding: BufferEncoding = 'utf8'): Promise<string> =>
  new Promise(resolve => {
    exec(command, { encoding, timeout: 2000, windowsHide: true }, (error, stdout) => resolve(error ? '' : stdout))
  })

export const detectPhpPaths = async (): Promise<string[]> => {
  const pathsSet = new Set<string>()

  try {
    const cmd = isWindows() ? 'where php' : 'which -a php'
    const out = await runDetectionCommand(cmd)
    if (out) {
      out.split(/\r?\n/).forEach(p => {
        const cleaned = p.trim()
        if (cleaned && fs.existsSync(cleaned)) {
          pathsSet.add(cleaned)
        }
      })
    }
  } catch (e) {}

  if (isWindows()) {
    const userHome = os.homedir()
    const commonPaths = [
      'C:\\php\\php.exe',
      'C:\\xampp\\php\\php.exe',
      path.join(userHome, 'AppData', 'Local', 'Herd', 'bin', 'php.exe'),
    ]

    const laragonPhpDir = 'C:\\laragon\\bin\\php'
    try {
      if (fs.existsSync(laragonPhpDir)) {
        const subdirs = fs.readdirSync(laragonPhpDir)
        subdirs.forEach(dir => {
          const p = path.join(laragonPhpDir, dir, 'php.exe')
          if (fs.existsSync(p)) {
            pathsSet.add(p)
          }
        })
      }
    } catch (e) {}

    commonPaths.forEach(p => {
      if (fs.existsSync(p)) {
        pathsSet.add(p)
      }
    })

    try {
      const out = await runDetectionCommand('wsl -l -q', 'utf16le')
      let distrosStr = out.toString()
      if (distrosStr.includes('\u0000')) {
        distrosStr = distrosStr.replace(/\u0000/g, '')
      }
      const distros = distrosStr
        .split(/\r?\n/)
        .map(d => d.trim())
        .filter(Boolean)
        .filter(d => !d.toLowerCase().includes('docker'))

      for (const distro of distros) {
        for (const wslPhp of await detectWslPhpPathsInDistro(distro)) {
          const uncPath = `\\\\wsl.localhost\\${distro}${wslPhp.replace(/\//g, '\\')}`
          pathsSet.add(uncPath)
        }
      }
    } catch (e) {}
  } else {
    const commonPaths = ['/usr/bin/php', '/usr/local/bin/php', '/opt/homebrew/bin/php']
    commonPaths.forEach(p => {
      if (fs.existsSync(p)) {
        pathsSet.add(p)
      }
    })
  }

  return Array.from(pathsSet)
}
