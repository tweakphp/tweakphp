import { describe, it, expect } from 'vitest'
import { buildCompletionPrompt, isCommentToCodeScenario, isInsideComment } from './prompt-builder'

describe('prompt-builder', () => {
  describe('isCommentToCodeScenario', () => {
    it('detects comment-to-code scenario for line comments', () => {
      const context = {
        language: 'php',
        textBeforeCursor: '// comment explaining what to do\n',
        textAfterCursor: '',
        cursorPosition: { lineNumber: 2, column: 1 },
      }
      expect(isCommentToCodeScenario(context)).toBe(true)
    })

    it('detects comment-to-code scenario for hash comments', () => {
      const context = {
        language: 'php',
        textBeforeCursor: '# fetch active users\n   ',
        textAfterCursor: '',
        cursorPosition: { lineNumber: 2, column: 4 },
      }
      expect(isCommentToCodeScenario(context)).toBe(true)
    })

    it('returns false when current line is not empty', () => {
      const context = {
        language: 'php',
        textBeforeCursor: '// comment\n$x = ',
        textAfterCursor: '',
        cursorPosition: { lineNumber: 2, column: 6 },
      }
      expect(isCommentToCodeScenario(context)).toBe(false)
    })
  })

  describe('isInsideComment', () => {
    it('detects inside multiline comment scenario', () => {
      const context = {
        language: 'php',
        textBeforeCursor: '/* this is inside a comment block ',
        textAfterCursor: ' */',
        cursorPosition: { lineNumber: 1, column: 35 },
      }
      expect(isInsideComment(context)).toBe(true)
    })

    it('detects inside singleline comment scenario', () => {
      const context = {
        language: 'php',
        textBeforeCursor: 'echo 1; // inline comment ',
        textAfterCursor: '',
        cursorPosition: { lineNumber: 1, column: 27 },
      }
      expect(isInsideComment(context)).toBe(true)
    })

    it('identifies standard code completion scenario', () => {
      const context = {
        language: 'php',
        textBeforeCursor: 'echo 1;',
        textAfterCursor: '',
        cursorPosition: { lineNumber: 1, column: 8 },
      }
      expect(isCommentToCodeScenario(context)).toBe(false)
      expect(isInsideComment(context)).toBe(false)
    })
  })

  describe('buildCompletionPrompt', () => {
    it('interpolates framework guidelines and cursor context', () => {
      const prompt = buildCompletionPrompt(
        {
          language: 'php',
          textBeforeCursor: 'User::',
          textAfterCursor: '',
          cursorPosition: { lineNumber: 1, column: 7 },
        },
        { info: { name: 'Laravel', version: '11', php_version: '8.3' } } as any,
        {
          aiPromptTemplateGenerateCodeFromComment: '',
          aiPromptTemplateCompleteComment: '',
          aiPromptTemplateCompleteCode: 'G:{{frameworkGuidelines}}|C:{{fullCodeWithCursor}}',
        }
      )

      expect(prompt).toContain('laravel v11 and PHP v8.3')
      expect(prompt).toContain('Eloquent')
      expect(prompt).toContain('|C:User::<cursor>')
    })

    it('uses the actual preceding comment even when blank lines separate comment and cursor', () => {
      const prompt = buildCompletionPrompt(
        {
          language: 'php',
          textBeforeCursor: '// fetch active users\n\n',
          textAfterCursor: '',
          cursorPosition: { lineNumber: 3, column: 1 },
        },
        { info: { name: 'Plain PHP' } } as any,
        {
          aiPromptTemplateGenerateCodeFromComment: 'COMMENT:{{commentLine}}',
          aiPromptTemplateCompleteComment: '',
          aiPromptTemplateCompleteCode: '',
        }
      )

      expect(prompt).toBe('COMMENT:// fetch active users')
    })
  })
})
