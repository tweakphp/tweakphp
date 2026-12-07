import type * as Monaco from 'monaco-editor'
import type { ICopilotApi } from '../../preload/preload'
import type { CopilotCompletionItem } from '../../types/copilot.type'

export interface CopilotInlineCompletionOptions {
  monaco: typeof Monaco
  editor: Monaco.editor.IStandaloneCodeEditor
  model: Monaco.editor.ITextModel
  copilotApi: ICopilotApi
  workspacePath?: string
  isWslPath?: boolean
  debounceMs?: number
  onError?: (message: string) => void
}

let instanceCounter = 0

const sleep = (ms: number, token: Monaco.CancellationToken): Promise<boolean> =>
  new Promise(resolve => {
    if (token.isCancellationRequested) {
      resolve(false)
      return
    }
    const timer = setTimeout(() => {
      sub.dispose()
      resolve(true)
    }, ms)
    const sub = token.onCancellationRequested(() => {
      clearTimeout(timer)
      sub.dispose()
      resolve(false)
    })
  })

/**
 * Registers a Monaco inline completions provider backed by the official
 * GitHub Copilot Language Server via IPC, handling document sync, request
 * cancellation, shown-item telemetry, and acceptance commands.
 */
export const registerCopilotCompletion = (options: CopilotInlineCompletionOptions): { dispose: () => void } => {
  const { monaco, editor, model, copilotApi, workspacePath, isWslPath = false, debounceMs = 150, onError } = options
  const uri = model.uri.toString()
  const languageId = model.getLanguageId()
  const acceptCommandId = `tweakphp.copilot.accept.${++instanceCounter}`
  const rawItems = new WeakMap<object, CopilotCompletionItem>()
  const disposables: Monaco.IDisposable[] = []
  let disposed = false
  let reqSeq = 0

  editor.updateOptions({ inlineSuggest: { enabled: true } })

  if (workspacePath && !isWslPath) {
    void copilotApi.setWorkspace(workspacePath)
  }

  void copilotApi.didOpen({
    uri,
    languageId,
    version: model.getVersionId(),
    text: model.getValue(),
  })

  disposables.push(
    model.onDidChangeContent(() => {
      if (disposed) return
      void copilotApi.didChange({
        uri,
        version: model.getVersionId(),
        text: model.getValue(),
        languageId,
      })
    })
  )

  disposables.push(
    editor.onDidFocusEditorText(() => {
      if (disposed) return
      void copilotApi.didFocus(uri)
    })
  )

  disposables.push(
    monaco.editor.registerCommand(acceptCommandId, (_accessor: unknown, command: any) => {
      if (command && typeof command.command === 'string') {
        void copilotApi.acceptCompletion(command)
      }
    })
  )

  const provider: Monaco.languages.InlineCompletionsProvider = {
    provideInlineCompletions: async (targetModel, position, context, token) => {
      if (disposed || targetModel !== model || token.isCancellationRequested) {
        return { items: [] }
      }

      if (debounceMs > 0) {
        const ok = await sleep(debounceMs, token)
        if (!ok || disposed || token.isCancellationRequested) {
          return { items: [] }
        }
      }

      const requestId = `copilot-${instanceCounter}-${++reqSeq}`
      const cancelSub = token.onCancellationRequested(() => {
        copilotApi.cancelInlineCompletion(requestId)
      })

      try {
        const modelOptions = model.getOptions()
        // LSP InlineCompletionTriggerKind: 1 = Invoked (Explicit), 2 = Automatic
        const triggerKind = context.triggerKind === monaco.languages.InlineCompletionTriggerKind.Explicit ? 1 : 2

        const response = await copilotApi.inlineCompletion({
          requestId,
          uri,
          version: model.getVersionId(),
          position: {
            line: position.lineNumber - 1,
            character: position.column - 1,
          },
          triggerKind,
          formattingOptions: {
            tabSize: modelOptions.tabSize,
            insertSpaces: modelOptions.insertSpaces,
          },
        })

        if (disposed || token.isCancellationRequested) {
          return { items: [] }
        }

        if (response.error) {
          onError?.(response.error)
          return { items: [] }
        }

        const items: Monaco.languages.InlineCompletion[] = (response.items || []).map(item => {
          const monacoItem: Monaco.languages.InlineCompletion = {
            insertText: item.insertText,
            range: new monaco.Range(
              item.range.start.line + 1,
              item.range.start.character + 1,
              item.range.end.line + 1,
              item.range.end.character + 1
            ),
            command: item.command
              ? {
                  id: acceptCommandId,
                  title: item.command.title || 'Accept Copilot Completion',
                  arguments: [item.command],
                }
              : undefined,
          }
          rawItems.set(monacoItem, item)
          return monacoItem
        })

        return { items }
      } catch (error) {
        if (!token.isCancellationRequested) {
          onError?.(error instanceof Error ? error.message : String(error))
        }
        return { items: [] }
      } finally {
        cancelSub.dispose()
      }
    },
    handleItemDidShow: (_completions, item) => {
      if (disposed) return
      const raw = rawItems.get(item)
      if (raw) {
        void copilotApi.didShowCompletion(raw)
      }
    },
    freeInlineCompletions: () => {},
  }

  disposables.push(monaco.languages.registerInlineCompletionsProvider(languageId, provider))

  return {
    dispose: () => {
      if (disposed) return
      disposed = true
      for (const d of disposables) {
        d.dispose()
      }
      disposables.length = 0
      void copilotApi.didClose(uri)
    },
  }
}
