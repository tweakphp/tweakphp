import type { AiProviderConfigs } from './ai/provider.type'

export type OutputMode = 'output' | 'stacked' | 'full'

export type LanguageServer = 'intelephense' | 'phpantom'

export interface Settings {
  version: string
  laravelPath: string
  php: string | ''
  theme: string
  editorFontSize: number
  editorWordWrap: string
  editorLineNumbers: string
  editorIndentGuides: string
  outputFontSize: number
  outputWordWrap: string
  outputLineNumbers: string
  outputIndentGuides: string
  layout: string
  outputMode: OutputMode
  languageServer: LanguageServer
  vimMode: string
  stackedDump: string
  windowWidth: number
  windowHeight: number
  intelephenseLicenseKey?: string
  aiStatus: boolean
  aiProvider?: string | null
  aiModelId?: string | null
  aiApiKey?: string | null
  aiBaseUrl?: string | null
  aiProviderConfigs?: AiProviderConfigs
  aiPromptTemplateGenerateCodeFromComment: string
  aiPromptTemplateCompleteComment: string
  aiPromptTemplateCompleteCode: string
  mcpEnabled?: boolean
  mcpPort?: number
  streaming: boolean
  queryLog: boolean
  dockerKubectlExecutionTimeoutSeconds: number
}
