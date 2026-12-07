<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useExecuteStore } from '../stores/execute'
  import { useTabsStore } from '../stores/tabs'
  import { useVaporStore } from '../stores/vapor'
  import Container from '../components/Container.vue'
  import events from '../events'
  import { useSettingsStore } from '../stores/settings'
  import Editor from '../components/Editor.vue'
  import { useRoute } from 'vue-router'
  import router from '../router/index'
  import { Tab } from '../../types/tab.type'
  import { Splitpanes, Pane } from 'splitpanes'
  import 'splitpanes/dist/splitpanes.css'
  import StackedOutput from '../components/StackedOutput.vue'
  import { useLoadersStore } from '../stores/loaders'
  import { useCodeExecution } from '../composables/useCodeExecution'
  import { isRemoteOnly } from '../stores/tabs'
  import { joinResultOutputs, visibleResults } from '../utils/output'
  import { useSnippetsStore } from '../stores/snippets'
  import { handleProjectShortcut } from '../utils/project-shortcuts'
  import { parseClientInfoJson } from '../../shared/client-info'

  const settingsStore = useSettingsStore()
  const executeStore = useExecuteStore()
  const vaporStore = useVaporStore()
  const tabsStore = useTabsStore()
  const codeEditor = ref<InstanceType<typeof Editor> | null>(null)
  const resultEditor = ref<InstanceType<typeof Editor> | null>(null)
  const loadersStore = useLoadersStore()
  const snippetsStore = useSnippetsStore()

  const tabsContainer = ref<HTMLDivElement | null>(null)

  const tab = ref<Tab>({
    id: 0,
    type: '',
    name: '',
    code: '',
    path: '',
    execution: 'local',
    result: [],
    pane: {
      code: 50,
      result: 50,
    },
    info: {
      name: '',
      php_version: '',
      version: '',
    },
  })
  const route = useRoute()

  const rawOutput = computed(() => joinResultOutputs(visibleResults(tab.value.result, 'explicit')))

  const { executeHandler, getLoader } = useCodeExecution({
    tab,
    codeEditor,
    settingsStore,
    executeStore,
    tabsStore,
    loadersStore,
  })

  // The global execution router (execution-events.ts) applies stream events and
  // replies straight to the store tab: mirror the result into the code editor
  // whenever it changes, whatever run updated it.
  watch(rawOutput, () => {
    if (resultEditor.value) {
      resultEditor.value.updateValue(rawOutput.value)
    }
  })

  const lspRestartSuccessListener = () => {
    console.log('LSP restart success, reconnecting editors...')
    if (codeEditor.value) {
      codeEditor.value.reconnectLsp()
    }
  }

  const vaporRequestEnvironmentTab = () => {
    if (!tabsStore.current?.id || !tabsStore.current?.path) {
      console.warn('No current tab or path set, cannot request environments.')
      return
    }
    vaporStore.setClientPath(tab.value.id, String(tabsStore.current?.path))
    const config = JSON.parse(JSON.stringify(vaporStore.getConnectionConfig(tabsStore.current?.id)))
    window.ipcRenderer.send('client.action', {
      type: 'getEnvironments',
      connection: config,
    })
  }

  const vaporResponseEnvironmentTab = (e: any) => {
    if (!tabsStore.current?.id) {
      console.warn('No current tab or path set, cannot request environments.')
      return
    }
    const reply = e.detail
    if (reply.type === 'getEnvironments') {
      vaporStore.setEnviroments(tabsStore.current?.id, e.detail.result)
    }
  }

  const keydownListener = (event: KeyboardEvent) => {
    handleProjectShortcut(
      event,
      () => {
        if (tab.value.type === 'code') executeHandler()
      },
      () => events.dispatchEvent(new CustomEvent('tab.archive.request', { detail: tab.value.id }))
    )
  }

  const infoReplyListener = (e: any) => {
    const parsed = parseClientInfoJson(e.detail)
    if (!parsed) {
      return
    }
    tab.value.info = {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      php_version: typeof parsed.php_version === 'string' ? parsed.php_version : '',
      version: typeof parsed.version === 'string' ? parsed.version : '',
    }
    tabsStore.updateTab(tab.value)
  }

  const applyPendingSnippetInsert = async () => {
    const pending = snippetsStore.pendingInsert
    if (!pending || pending.tabId !== tab.value.id) {
      return
    }
    await nextTick()
    if (snippetsStore.pendingInsert !== pending || pending.tabId !== tab.value.id || !codeEditor.value?.isReady())
      return
    snippetsStore.consumePendingInsert()
    if (pending.mode === 'replace') {
      codeEditor.value.updateValue(pending.code)
      codeEditor.value.focusEditor()
    } else {
      codeEditor.value.insertTextAtPosition(pending.code, pending.position)
      codeEditor.value.focusEditor(false)
    }
  }

  // The snippets modal lives above this view: apply inserts as soon as they
  // are requested instead of waiting for a route-driven remount
  watch(
    () => snippetsStore.pendingInsert,
    () => {
      void applyPendingSnippetInsert()
    }
  )

  const getInfo = () => {
    // Vapor environments are discovered from the local project path
    if (tab.value.path) {
      vaporRequestEnvironmentTab()
    }
    let connection = tabsStore.getConnectionConfig(tab.value)
    const { loader } = tab.value
    const loaderCode = getLoader(loader ?? '')

    if (connection && tab.value.type === 'code') {
      if (connection.type === 'local' && !(settingsStore.settings.php ?? '').trim()) {
        return
      }
      window.ipcRenderer.send('client.info', {
        connection: JSON.parse(JSON.stringify(connection)),
        loader: loaderCode,
      })
    }
  }

  const tabsContainerWheelListener = (event: WheelEvent) => {
    if (event.deltaY !== 0) {
      event.preventDefault()
      tabsContainer.value!.scrollLeft += event.deltaY as number
      tabsStore.setScrollPosition(tabsContainer.value!.scrollLeft)
    }
  }

  const paneResized = (e: any) => {
    if (tabsStore.current) {
      tabsStore.current.pane.code = e[0].size
      tabsStore.current.pane.result = e[1].size
      tabsStore.updateTab(tabsStore.current)
    }
  }

  let isMountedReady = false

  onMounted(async () => {
    window.ipcRenderer.on('lsp.restart.success', lspRestartSuccessListener)

    let params: any = route.params
    if (params.id) {
      let t = tabsStore.findTab(params.id)
      if (t) {
        tab.value = t
        tabsStore.setCurrent(tab.value)
      }
    }
    if (!tab.value.id) {
      let t = tabsStore.getCurrent()
      if (t) {
        tab.value = t
        setCurrentTab(tab.value)
      }
    }
    if (!tab.value.id) {
      return
    }

    // remote-only projects run PHP on the server, a local PHP binary is not needed
    const requiresLocalPhp = (tab.value.execution || 'local') === 'local' && !isRemoteOnly(tab.value)
    if (requiresLocalPhp && !(settingsStore.settings.php ?? '').trim()) {
      await router.replace({ name: 'settings', query: { missingPhp: '1' } })
      await nextTick()
      events.dispatchEvent(new CustomEvent('settings.php-required', { detail: { tabId: tab.value.id } }))
      return
    }

    events.addEventListener('client.info.reply', infoReplyListener)
    getInfo()
    await nextTick()
    isMountedReady = true

    await applyPendingSnippetInsert()

    window.addEventListener('keydown', keydownListener)
    events.addEventListener('execute', executeHandler)
    events.addEventListener('client.action.reply', vaporResponseEnvironmentTab)
    if (tabsContainer.value) {
      tabsContainer.value.scrollLeft = tabsStore.scrollPosition
      tabsContainer.value.addEventListener('wheel', tabsContainerWheelListener)
    }
  })

  onBeforeUnmount(async () => {
    window.ipcRenderer.removeListener('lsp.restart.success', lspRestartSuccessListener)
    window.removeEventListener('keydown', keydownListener)
    events.removeEventListener('client.info.reply', infoReplyListener)
    events.removeEventListener('client.action.reply', vaporResponseEnvironmentTab)
    events.removeEventListener('execute', executeHandler)
    if (tab.value.id && codeEditor.value) {
      snippetsStore.setLastCursor(tab.value.id, codeEditor.value.getPosition())
    }
    if (tabsContainer.value) {
      tabsContainer.value.removeEventListener('wheel', tabsContainerWheelListener)
    }
  })

  watch(
    () => tab.value.code,
    () => {
      tabsStore.updateTab(tab.value)
    }
  )

  watch(
    [
      () => tab.value.execution,
      () => tab.value.connection_id,
      () => tab.value.loader,
      () => tab.value.type,
      () => tab.value.path,
    ],
    async () => {
      if (!isMountedReady) {
        return
      }
      await nextTick()
      getInfo()
    }
  )

  const setCurrentTab = async (t: Tab) => {
    tabsStore.setCurrent(t)
    await router.replace({ name: 'code', params: { id: t.id } })
  }

  // Push sync (MCP tools): the store reloads tabs from the database and swaps
  // the tab objects. This view keeps a local `tab` reference for the editor,
  // so re-sync it after every external reload: pick up code/metadata written
  // via MCP, follow an MCP-driven project switch, and fall back when the open
  // project was removed.
  watch(
    () => tabsStore.reloadVersion,
    () => {
      const openId = tab.value.id
      if (!openId) {
        return
      }

      const fresh = tabsStore.findTab(openId)
      const storeCurrent = tabsStore.getCurrent()

      if (fresh && storeCurrent && storeCurrent.id !== openId) {
        // MCP switched the active project (set_active_project): follow it.
        // router.replace on the same route does not remount this view, so
        // the local tab reference must be swapped explicitly.
        tab.value = storeCurrent
        void setCurrentTab(storeCurrent)
        return
      }

      if (fresh) {
        // same project: take the fresh object (MCP code/metadata writes)
        tab.value = fresh
        return
      }

      // the open project was removed via MCP: fall back to another one
      if (storeCurrent) {
        tab.value = storeCurrent
        void setCurrentTab(storeCurrent)
      } else {
        void router.replace({ name: 'home' })
      }
    }
  )

  watch(
    () => settingsStore.colors.backgroundLight,
    color => {
      const rootStyle = document.documentElement.style
      rootStyle.setProperty('--splitter-gutter-bg', color)
    },
    { immediate: true }
  )

  watch(
    () => settingsStore.settings.outputMode,
    async () => {
      await nextTick()
      if (resultEditor.value) {
        resultEditor.value.updateValue(rawOutput.value)
      }
    }
  )
</script>

<template>
  <Container v-if="tab && route.params.id" class="pt-[38px]">
    <Splitpanes
      v-if="tab.type === 'code'"
      v-bind:horizontal="settingsStore.settings.layout === 'horizontal'"
      class="default-theme"
      @resized="paneResized"
    >
      <pane :size="tab.pane.code">
        <Editor
          :key="`code-${tab.id}`"
          ref="codeEditor"
          :editor-id="`${tab.id}-${Date.now()}-code`"
          v-model:value="tab.code"
          language="php"
          :wrap="true"
          :style="{
            borderColor: settingsStore.colors.border,
          }"
          :path="tab.path"
          :auto-focus="true"
          :enable-history="true"
          :with-ai-completion="true"
          @cursor-change="snippetsStore.setLastCursor(tab.id, $event)"
          @ready="applyPendingSnippetInsert"
        />
      </pane>
      <pane :size="tab.pane.result">
        <Editor
          v-if="settingsStore.settings.outputMode === 'output'"
          :key="`result-${tab.id}`"
          ref="resultEditor"
          :editor-id="`${tab.id}-result`"
          :value="rawOutput"
          language="output"
          :readonly="true"
          :wrap="true"
        />
        <StackedOutput v-else :output="tab.result" />
      </pane>
    </Splitpanes>
  </Container>
</template>
