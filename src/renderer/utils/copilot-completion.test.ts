import { describe, it, expect, vi, beforeEach } from 'vitest'
import { registerCopilotCompletion } from './copilot-completion'

describe('registerCopilotCompletion', () => {
  let contentListener: (() => void) | null = null
  let focusListener: (() => void) | null = null
  let registeredProvider: any = null
  let registeredCommandHandler: ((accessor: unknown, ...args: any[]) => void) | null = null

  const createMocks = () => {
    contentListener = null
    focusListener = null
    registeredProvider = null
    registeredCommandHandler = null

    class FakeRange {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number
      ) {}
    }

    const model: any = {
      uri: { toString: () => 'file:///project/tab1.php' },
      getLanguageId: () => 'php',
      getVersionId: () => 3,
      getValue: () => '<?php\necho ',
      getOptions: () => ({ tabSize: 4, insertSpaces: true }),
      onDidChangeContent: vi.fn(cb => {
        contentListener = cb
        return { dispose: vi.fn() }
      }),
    }

    const editor: any = {
      updateOptions: vi.fn(),
      onDidFocusEditorText: vi.fn(cb => {
        focusListener = cb
        return { dispose: vi.fn() }
      }),
    }

    const monaco: any = {
      Range: FakeRange,
      languages: {
        InlineCompletionTriggerKind: { Automatic: 0, Explicit: 1 },
        registerInlineCompletionsProvider: vi.fn((_lang, provider) => {
          registeredProvider = provider
          return { dispose: vi.fn() }
        }),
      },
      editor: {
        registerCommand: vi.fn((_id, handler) => {
          registeredCommandHandler = handler
          return { dispose: vi.fn() }
        }),
      },
    }

    const copilotApi: any = {
      setWorkspace: vi.fn().mockResolvedValue(undefined),
      didOpen: vi.fn().mockResolvedValue(undefined),
      didChange: vi.fn().mockResolvedValue(undefined),
      didFocus: vi.fn().mockResolvedValue(undefined),
      didClose: vi.fn().mockResolvedValue(undefined),
      inlineCompletion: vi.fn(),
      cancelInlineCompletion: vi.fn(),
      didShowCompletion: vi.fn().mockResolvedValue(undefined),
      acceptCompletion: vi.fn().mockResolvedValue(undefined),
    }

    return { monaco, editor, model, copilotApi }
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('syncs document lifecycle and translates 1-based Monaco positions to 0-based LSP requests', async () => {
    const { monaco, editor, model, copilotApi } = createMocks()
    const rawItem = {
      insertText: '"hello";',
      range: { start: { line: 1, character: 5 }, end: { line: 1, character: 5 } },
      command: { command: 'github.copilot.didAcceptCompletionItem', arguments: ['id-1'] },
    }
    copilotApi.inlineCompletion.mockResolvedValue({ items: [rawItem], error: null })

    const handle = registerCopilotCompletion({
      monaco,
      editor,
      model,
      copilotApi,
      workspacePath: '/project',
      debounceMs: 0,
    })

    expect(copilotApi.setWorkspace).toHaveBeenCalledWith('/project')
    expect(copilotApi.didOpen).toHaveBeenCalledWith({
      uri: 'file:///project/tab1.php',
      languageId: 'php',
      version: 3,
      text: '<?php\necho ',
    })

    contentListener?.()
    expect(copilotApi.didChange).toHaveBeenCalled()

    focusListener?.()
    expect(copilotApi.didFocus).toHaveBeenCalledWith('file:///project/tab1.php')

    const token: any = {
      isCancellationRequested: false,
      onCancellationRequested: vi.fn(() => ({ dispose: vi.fn() })),
    }

    const result = await registeredProvider.provideInlineCompletions(
      model,
      { lineNumber: 2, column: 6 },
      { triggerKind: 0 },
      token
    )

    expect(copilotApi.inlineCompletion).toHaveBeenCalledWith(
      expect.objectContaining({
        uri: 'file:///project/tab1.php',
        version: 3,
        position: { line: 1, character: 5 },
        triggerKind: 2,
      })
    )

    expect(result.items).toHaveLength(1)
    expect(result.items[0].insertText).toBe('"hello";')
    expect(result.items[0].range).toEqual({
      startLineNumber: 2,
      startColumn: 6,
      endLineNumber: 2,
      endColumn: 6,
    })

    registeredProvider.handleItemDidShow(result, result.items[0])
    expect(copilotApi.didShowCompletion).toHaveBeenCalledWith(rawItem)

    registeredCommandHandler?.({}, ...(result.items[0].command.arguments || []))
    expect(copilotApi.acceptCompletion).toHaveBeenCalledWith(rawItem.command)

    handle.dispose()
    expect(copilotApi.didClose).toHaveBeenCalledWith('file:///project/tab1.php')
  })
})
