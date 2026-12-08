import {
  DEFAULT_PROMPT_COMPLETE_CODE,
  DEFAULT_PROMPT_COMPLETE_COMMENT,
  DEFAULT_PROMPT_GENERATE_CODE_FROM_COMMENT,
} from '../../types/ai/prompts.ts'
import type { Settings } from '../../types/settings.type.ts'
import type { Tab } from '../../types/tab.type.ts'

export interface CompletionContext {
  language: string
  textBeforeCursor: string
  textAfterCursor: string
  cursorPosition: {
    lineNumber: number
    column: number
  }
}

export interface AiCompletionMetadata {
  completionMetadata: CompletionContext
}

/**
 * Returns the preceding comment line if the user intends to generate code
 * from a comment (preceding meaningful line is a non-empty comment and the
 * current line is empty), otherwise `null`.
 */
export function findPrecedingCommentLine(context: CompletionContext): string | null {
  const lines = context.textBeforeCursor.split('\n')

  const currentLine = lines[lines.length - 1]
  if (currentLine.trim() !== '') {
    return null
  }

  for (let i = lines.length - 2; i >= 0; i--) {
    const lastMeaningfulLine = lines[i].trim()

    if (lastMeaningfulLine !== '') {
      const isComment = lastMeaningfulLine.startsWith('//') || lastMeaningfulLine.startsWith('#')

      if (!isComment) {
        return null
      }

      const commentContent = lastMeaningfulLine.startsWith('//')
        ? lastMeaningfulLine.substring(2)
        : lastMeaningfulLine.substring(1)

      return commentContent.trim() !== '' ? lastMeaningfulLine : null
    }
  }

  return null
}

/**
 * Determines if the user intends to generate code from a comment.
 */
export function isCommentToCodeScenario(context: CompletionContext): boolean {
  return findPrecedingCommentLine(context) !== null
}

/**
 * Determines if the cursor is currently inside a comment block.
 */
export function isInsideComment(context: CompletionContext): boolean {
  const textBeforeCursor = context.textBeforeCursor

  const lastMultiLineStart = textBeforeCursor.lastIndexOf('/*')
  const lastMultiLineEnd = textBeforeCursor.lastIndexOf('*/')

  if (lastMultiLineStart > lastMultiLineEnd) {
    return true
  }

  const lines = textBeforeCursor.split('\n')
  const currentLineBeforeCursor = lines[lines.length - 1] || ''
  const singleLineCommentPos = Math.max(currentLineBeforeCursor.indexOf('//'), currentLineBeforeCursor.indexOf('#'))

  return singleLineCommentPos !== -1
}

/**
 * Builds a prompt tailored to comment-to-code generation, comment completion,
 * or code completion using the active tab's framework/PHP metadata.
 */
export function buildCompletionPrompt(
  context: CompletionContext,
  tab: Tab,
  settings: Pick<
    Settings,
    'aiPromptTemplateGenerateCodeFromComment' | 'aiPromptTemplateCompleteComment' | 'aiPromptTemplateCompleteCode'
  >
): string {
  const fullCodeWithCursor = `${context.textBeforeCursor}<cursor>${context.textAfterCursor}`

  const framework = tab.info?.name?.toLowerCase() || 'plain php'
  const frameworkVersion = tab.info?.version ? ` v${tab.info.version}` : 'an unknown version of framework'
  const phpVersion = tab.info?.php_version ? `PHP v${tab.info.php_version}` : 'an unknown PHP version'

  let frameworkGuidelines = `Follow best practices and conventions for ${framework}${frameworkVersion} and ${phpVersion} development.\n`
  if (framework === 'laravel') {
    frameworkGuidelines += `Leverage Laravel's core features, such as its helper functions, Facades, and Collection classes, to write idiomatic and efficient code. Prioritize Eloquent for database interactions and Blade for templating.\n`
  }
  if (framework === 'plain php') {
    frameworkGuidelines += `Focus on writing secure, efficient, and maintainable PHP code. Adhere to PSR standards and best practices for modern PHP development.`
  }

  let promptTemplate = ''

  const precedingComment = findPrecedingCommentLine(context)
  if (precedingComment !== null) {
    promptTemplate = settings.aiPromptTemplateGenerateCodeFromComment || DEFAULT_PROMPT_GENERATE_CODE_FROM_COMMENT
    promptTemplate = promptTemplate.replace('{{commentLine}}', precedingComment)
  } else if (isInsideComment(context)) {
    promptTemplate = settings.aiPromptTemplateCompleteComment || DEFAULT_PROMPT_COMPLETE_COMMENT
  } else {
    promptTemplate = settings.aiPromptTemplateCompleteCode || DEFAULT_PROMPT_COMPLETE_CODE
  }

  return promptTemplate
    .replace('{{frameworkGuidelines}}', frameworkGuidelines)
    .replace('{{fullCodeWithCursor}}', fullCodeWithCursor)
}
