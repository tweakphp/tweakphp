export type CopilotStatusKind = 'Normal' | 'Error' | 'Warning' | 'Inactive'

export interface CopilotCommand {
  command: string
  title?: string
  arguments?: unknown[]
}

export interface CopilotStatus {
  signedIn: boolean
  user: string | null
  kind: CopilotStatusKind
  busy: boolean
  message: string | null
}

export interface CopilotSignInCode {
  userCode: string
  verificationUri: string
}

export interface CopilotSignInResult {
  success: boolean
  user: string | null
  error: string | null
}

export interface CopilotPosition {
  line: number
  character: number
}

export interface CopilotRange {
  start: CopilotPosition
  end: CopilotPosition
}

export interface CopilotCompletionItem {
  insertText: string
  range: CopilotRange
  command?: CopilotCommand
}

export interface CopilotInlineCompletionRequest {
  requestId: string
  uri: string
  version: number
  position: CopilotPosition
  triggerKind: number
  formattingOptions?: {
    tabSize: number
    insertSpaces: boolean
  }
}

export interface CopilotInlineCompletionResponse {
  items: CopilotCompletionItem[]
  error?: string | null
}
