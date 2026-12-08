<script lang="ts">
  import type * as Monaco from 'monaco-editor'

  // Models created here can be shared by multiple editor instances with the
  // same URI. Dispose them only after the last instance releases them.
  const managedModels = new Map<Monaco.editor.ITextModel, number>()
</script>

<script setup lang="ts">
  import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import * as monaco from 'monaco-editor'
  import { MonacoLanguageClient } from 'monaco-languageclient'
  import { toSocket, WebSocketMessageReader, WebSocketMessageWriter } from 'vscode-ws-jsonrpc'
  import { CloseAction, ErrorAction } from 'vscode-languageclient'
  import { initVimMode } from 'monaco-vim'
  import { installOutputLanguage, installPHPLanguage, installThemes } from '../editor'
  import { useSettingsStore } from '../stores/settings'
  import { useLspStore } from '../stores/lsp'
  import { useTabsStore } from '../stores/tabs'
  import { registerCompletion } from 'monacopilot'
  import ToastAlert from '@/components/ToastAlert.vue'
  import events from '../events'
  import { normalizedSnippetLength } from '../utils/snippet-insertion'
  import {
    buildLanguageServerInitializationOptions,
    closeWebSockets,
    hasOpenWebSocket,
    isWslWorkspacePath,
    stopLanguageClientSafely,
  } from '../utils/language-server'
  import { registerCopilotCompletion } from '../utils/copilot-completion'

  const settingsStore = useSettingsStore()
  const lspStore = useLspStore()
  const tabsStore = useTabsStore()

  // Props
  const props = defineProps({
    enableHistory: {
      type: Boolean,
      default: false,
    },
    editorId: {
      type: String,
    },
    language: {
      type: String,
      default: 'php',
    },
    readonly: {
      type: Boolean,
      default: false,
    },
    value: {
      type: String,
      default: '',
    },
    wrap: {
      type: Boolean,
      default: false,
    },
    path: {
      type: String,
    },
    autoFocus: {
      type: Boolean,
      default: false,
    },
    withAiCompletion: {
      type: Boolean,
      default: false,
    },
  })

  const errorAiCompletion = ref<string | null>(null)
  const editorContainer = ref(null)

  const vimMode = ref<ReturnType<typeof initVimMode> | null>(null)

  const isUpdatingFromHistory = ref(false)

  function saveHistoryNow(tabId: number, code: string, cursor: monaco.IPosition) {
    if (!window.historyApi) {
      console.warn('History API is not available')
      return
    }
    window.historyApi.add(tabId, code, cursor)
  }

  let languageClient: MonacoLanguageClient | null = null
  let clientStarting = false
  let editor: monaco.editor.IStandaloneCodeEditor | null = null
  let editorModel: monaco.editor.ITextModel | null = null
  let aiCompletionHandle: { dispose: () => void } | null = null
  let connectionInterval: ReturnType<typeof setInterval> | null = null
  let connectionPending = false
  let disposed = false
  const sockets = new Set<WebSocket>()
  const emit = defineEmits(['update:value', 'cursor-change', 'ready'])

  // External value changes (e.g. code written by the MCP tools via the tabs
  // store reload): keep the Monaco editor in sync with props.value.
  // The identity check prevents feedback loops with our own update:value
  // emissions (user typing round-trips through the parent with equal value),
  // and the flag keeps the programmatic setValue from re-emitting.
  watch(
    () => props.value,
    value => {
      if (!editor || value === undefined || value === null) return
      if (editor.getValue() === value) return

      const position = editor.getPosition()
      isUpdatingFromHistory.value = true
      editor.setValue(value)
      if (position) {
        editor.setPosition(position)
      }
      isUpdatingFromHistory.value = false
    }
  )

  watch(
    () => props.readonly,
    readonly => editor?.updateOptions({ readOnly: readonly }),
    { flush: 'sync' }
  )

  if (props.language === 'php') {
    installPHPLanguage()
  }

  if (props.language === 'output') {
    installOutputLanguage()
  }

  const disposeAiCompletion = () => {
    aiCompletionHandle?.dispose()
    aiCompletionHandle = null
  }

  const setupAiCompletion = () => {
    disposeAiCompletion()
    errorAiCompletion.value = null
    if (!props.withAiCompletion || !settingsStore.settings.aiStatus || !editor || !editorModel) {
      return
    }

    if (settingsStore.settings.aiProvider === 'copilot') {
      if (!window.copilotApi) return
      aiCompletionHandle = registerCopilotCompletion({
        monaco,
        editor,
        model: editorModel,
        copilotApi: window.copilotApi,
        workspacePath: props.path,
        isWslPath: props.path ? isWslWorkspacePath(props.path) : false,
        onError: message => {
          errorAiCompletion.value = message
        },
      })
      return
    }

    const registration = registerCompletion(monaco, editor, {
      language: 'php',
      trigger: 'onIdle',
      enableCaching: false,
      requestHandler: async ({ body }) => {
        return await window.ipcRenderer.invoke('ai:get-completion', {
          context: body,
          tab: JSON.parse(JSON.stringify(tabsStore.current)),
        })
      },
      onError: error => {
        errorAiCompletion.value = error.message
      },
    })
    aiCompletionHandle = { dispose: () => registration.deregister() }
  }

  watch([() => settingsStore.settings.aiStatus, () => settingsStore.settings.aiProvider], () => setupAiCompletion())

  onMounted(async () => {
    installThemes()

    if (editorContainer.value) {
      const s = settingsStore.settings
      const isOutput = props.language === 'output'
      const fontSize = isOutput ? s.outputFontSize : s.editorFontSize
      const wordWrap = isOutput ? s.outputWordWrap : s.editorWordWrap
      const lineNumbers = isOutput ? s.outputLineNumbers : s.editorLineNumbers
      const indentGuides = isOutput ? s.outputIndentGuides : s.editorIndentGuides

      editor = monaco.editor.create(editorContainer.value, {
        model: null,
        readOnly: props.readonly,
        fontSize,
        minimap: {
          enabled: false,
        },
        wordWrap: wordWrap as 'on' | 'off' | 'wordWrapColumn' | 'bounded',
        lineNumbers: lineNumbers === 'off' ? 'off' : 'on',
        guides: {
          indentation: indentGuides !== 'off',
        },
        theme: settingsStore.settings.theme,
        stickyScroll: {
          enabled: false,
        },
        automaticLayout: true,
        glyphMargin: false,
        scrollBeyondLastLine: false,
        lightbulb: { enabled: 'off' as monaco.editor.ShowLightbulbIconMode },
        // Default word separators minus `$`, so double-clicking a PHP
        // variable selects it including the dollar sign
        wordSeparators: '`~!@#%^&*()-=+[{]}\\|;:\'",.<>/?',
      })

      if (!props.readonly) {
        editor.addAction({
          id: 'save-snippet',
          label: 'Save Snippet',
          keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS],
          contextMenuGroupId: '9_snippets',
          contextMenuOrder: 1,
          run: ed => {
            const selection = ed.getSelection()
            const model = ed.getModel()
            if (!model) {
              return
            }
            const code = selection && !selection.isEmpty() ? model.getValueInRange(selection) : ed.getValue()
            if (!code.trim()) {
              return
            }
            events.dispatchEvent(new CustomEvent('snippet.save.request', { detail: { code } }))
          },
        })
      }

      if (props.enableHistory) {
        editor.addAction({
          id: 'history-undo',
          label: 'History: Undo',
          keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ],
          run: () => {
            if (tabsStore.current) {
              window.historyApi.undo(tabsStore.current?.id)
            }
          },
        })

        editor.addAction({
          id: 'history-redo',
          label: 'History: Redo',
          keybindings: [
            monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY,
            monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ,
          ],
          run: () => {
            if (tabsStore.current) {
              window.historyApi.redo(tabsStore.current?.id)
            }
          },
        })

        editor.onDidChangeModelContent(() => {
          if (isUpdatingFromHistory.value) return

          const currentValue = editor!.getValue()
          emit('update:value', currentValue)

          const currentPosition = editor!.getPosition()
          if (currentPosition) {
            if (tabsStore.current) {
              saveHistoryNow(tabsStore.current?.id, currentValue, currentPosition)
            }
          }
        })

        window.historyApi.onUndoReply(data => {
          if (editor) {
            isUpdatingFromHistory.value = true
            editor.setValue(data.code)

            if (data.cursor) {
              editor.setPosition(data.cursor)
            }
            editor.focus()
            isUpdatingFromHistory.value = false
          }
        })

        window.historyApi.onRedoReply(data => {
          if (editor) {
            isUpdatingFromHistory.value = true
            editor.setValue(data.code)

            if (data.cursor) {
              editor.setPosition(data.cursor)
            }
            editor.focus()
            isUpdatingFromHistory.value = false
          }
        })

        if (tabsStore.current) {
          saveHistoryNow(tabsStore.current?.id, props.value, { lineNumber: 1, column: 1 })
        }
      } else {
        editor.onDidChangeModelContent(() => {
          emit('update:value', editor!.getValue())
        })
      }

      // Vim mode is pointless on a read-only preview (archive)
      if (settingsStore.settings.vimMode === 'on' && !props.readonly) {
        vimMode.value = initVimMode(editor)
      }

      // remote-only projects have no local path: fall back to a stable
      // virtual folder so the model URI is still unique per editor
      const file = `${props.path ?? 'remote'}/${props.editorId}.${props.language}`

      editorModel = monaco.editor.getModel(monaco.Uri.file(file))
      if (!editorModel) {
        editorModel = monaco.editor.createModel(props.value, props.language, monaco.Uri.file(file))
        managedModels.set(editorModel, 0)
      }
      if (managedModels.has(editorModel)) managedModels.set(editorModel, managedModels.get(editorModel)! + 1)

      editor.setModel(editorModel)
      editor.onDidChangeCursorPosition(event => emit('cursor-change', event.position))

      setupAiCompletion()

      editor.onDidChangeModelContent(() => {
        if (editor) {
          emit('update:value', editor.getValue())
        }
      })

      if (props.autoFocus) {
        focusEditor()
      }
      emit('cursor-change', editor.getPosition())
      emit('ready')

      if (!props.readonly && props.path && props.language === 'php' && !isWslWorkspacePath(props.path)) {
        connectionInterval = setInterval(async () => {
          if (connectionPending || disposed) return
          connectionPending = true
          try {
            await createWebSocketClient(`ws://127.0.0.1:${window.platformInfo.getLspPort()}`)
            if (connectionInterval) clearInterval(connectionInterval)
            connectionInterval = null
          } catch (error) {
            if (!disposed) console.error('WebSocket connection failed, retrying...', error)
          } finally {
            connectionPending = false
          }
        }, 1000)
      }
    }
  })

  onBeforeUnmount(async () => {
    disposed = true
    if (connectionInterval) clearInterval(connectionInterval)
    if (props.language === 'php' && !props.readonly && props.path && !isWslWorkspacePath(props.path)) {
      lspStore.setDisconnected()
    }

    if (props.enableHistory) {
      window.historyApi.removeAllListeners()
    }

    disposeAiCompletion()

    if (editor) {
      if (vimMode.value) {
        vimMode.value.dispose()
      }

      editor.dispose()
    }

    // Stop the LSP client before closing open sockets or disposing the model
    // so shutdown/exit travel over an open socket and didClose isn't sent to a dead one.
    if (!clientStarting) {
      await stopLanguageClientSafely(languageClient, () => hasOpenWebSocket(sockets))
      closeWebSockets(sockets)
      languageClient = null
    } else {
      // Let an in-flight start() settle on an OPEN socket; webSocket.onopen's
      // finally block stops and closes it once start() resolves or rejects.
      closeWebSockets(sockets, { onlyConnecting: true })
    }

    if (editorModel && managedModels.has(editorModel)) {
      const remaining = managedModels.get(editorModel)! - 1
      if (remaining === 0) {
        managedModels.delete(editorModel)
        editorModel.dispose()
      } else {
        managedModels.set(editorModel, remaining)
      }
    }
  })

  const updateValue = (value: any) => {
    if (editor) {
      editor.setValue(value)
    }
  }

  const focusEditor = (moveToEnd = true) => {
    if (editor) {
      const model = editor.getModel()
      if (model && moveToEnd) {
        const lineCount = model.getLineCount()
        const lastLine = model.getLineContent(lineCount)
        const lastColumn = lastLine.length + 1 // Column is 1-based index

        editor.setPosition({
          lineNumber: lineCount,
          column: lastColumn,
        })
      }
      editor.focus()
    }
  }

  const reconnectLsp = async () => {
    if (!clientStarting) {
      await stopLanguageClientSafely(languageClient, () => hasOpenWebSocket(sockets))
      closeWebSockets(sockets)
      languageClient = null
    } else {
      closeWebSockets(sockets, { onlyConnecting: true })
    }

    await createWebSocketClient(`ws://127.0.0.1:${window.platformInfo.getLspPort()}`)
  }

  const createWebSocketClient = (url: string) => {
    return new Promise<void>((resolve, reject) => {
      lspStore.setConnecting()
      const webSocket = new WebSocket(url)
      sockets.add(webSocket)

      webSocket.onopen = async () => {
        if (disposed) {
          webSocket.close()
          reject(new Error('Editor disposed'))
          return
        }
        const socket = toSocket(webSocket)
        const messageTransports = {
          reader: new WebSocketMessageReader(socket),
          writer: new WebSocketMessageWriter(socket),
        }
        const client = createLanguageClient(messageTransports)
        languageClient = client

        try {
          clientStarting = true
          await client.start()
          if (!disposed) {
            lspStore.setConnected()
          }
        } catch {
          if (!disposed) {
            lspStore.setDisconnected()
          }
        } finally {
          clientStarting = false
          if (disposed) {
            await stopLanguageClientSafely(client, () => webSocket.readyState === WebSocket.OPEN)
            closeWebSockets([webSocket])
            if (languageClient === client) {
              languageClient = null
            }
          }
        }

        resolve()
      }

      // webSocket.onmessage = message => {
      //   console.log(message)
      // }

      webSocket.onerror = error => {
        if (!disposed) lspStore.setDisconnected()
        reject(error)
      }

      webSocket.onclose = () => {
        sockets.delete(webSocket)
        if (!disposed) lspStore.setDisconnected()
      }
    })
  }

  const createLanguageClient = (messageTransports: {
    reader: WebSocketMessageReader
    writer: WebSocketMessageWriter
  }) => {
    const workspacePath = `${props.path}`

    return new MonacoLanguageClient({
      id: props.editorId,
      name: 'PHP Language Client',
      clientOptions: {
        documentSelector: ['php'],
        workspaceFolder: {
          index: props.editorId,
          name: 'workspace-' + props.editorId,
          uri: monaco.Uri.file(workspacePath),
        },
        initializationOptions: buildLanguageServerInitializationOptions({
          languageServer: settingsStore.settings.languageServer,
          workspacePath: `${props.path}`,
          tempDir: window.platformInfo.getTempDir(),
          intelephenseLicenseKey: settingsStore.settings.intelephenseLicenseKey,
        }),
        errorHandler: {
          error: () => ({ action: ErrorAction.Continue }),
          closed: () => ({ action: CloseAction.DoNotRestart }),
        },
      },
      connectionProvider: {
        get: () => Promise.resolve(messageTransports),
      },
    })
  }

  const getSelectedText = (): string => {
    if (!editor) return ''
    const selection = editor.getSelection()
    const model = editor.getModel()
    if (!selection || !model || selection.isEmpty()) return ''
    return model.getValueInRange(selection)
  }

  const getPosition = (): monaco.IPosition | null => {
    return editor ? editor.getPosition() : null
  }

  const insertTextAtPosition = (text: string, position: monaco.IPosition | null) => {
    if (!editor) return
    const model = editor.getModel()
    if (!model) return

    let pos = position
    if (!pos || pos.lineNumber > model.getLineCount()) {
      const lineCount = model.getLineCount()
      pos = { lineNumber: lineCount, column: model.getLineContent(lineCount).length + 1 }
    } else {
      const lineLength = model.getLineContent(pos.lineNumber).length
      pos = { lineNumber: pos.lineNumber, column: Math.min(pos.column, lineLength + 1) }
    }

    const offset = model.getOffsetAt(pos)
    editor.pushUndoStop()
    editor.executeEdits('snippet', [
      {
        range: new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column),
        text,
        forceMoveMarkers: true,
      },
    ])
    editor.setPosition(model.getPositionAt(offset + normalizedSnippetLength(text, model.getEOL())))
    editor.pushUndoStop()
    editor.focus()
  }

  defineExpose({
    updateValue,
    focusEditor,
    reconnectLsp,
    getSelectedText,
    getPosition,
    isReady: () => Boolean(editor?.getModel()),
    insertTextAtPosition,
  })
</script>

<template>
  <div ref="editorContainer" class="relative w-full h-full">
    <ToastAlert
      :key="new Date().getTime()"
      v-if="errorAiCompletion"
      title="AI Completions Error"
      :message="errorAiCompletion"
    />
  </div>
</template>
