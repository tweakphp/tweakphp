<script setup lang="ts">
  import TextInput from '../TextInput.vue'
  import { onBeforeUnmount, onMounted, Ref, ref } from 'vue'
  import { ArrowPathIcon } from '@heroicons/vue/24/outline'
  import SelectInput from '../SelectInput.vue'
  import SecondaryButton from '../SecondaryButton.vue'
  import ErrorBanner from '../ErrorBanner.vue'
  import { ConnectionConfig } from '../../../types/kubectl.type'
  import events from '../../events'
  import { useKubectlStore } from '../../stores/kubectl'
  import { ActionReply } from '../../../types/client.type'
  import { getKubectlConnectionDisplayName } from '../../../shared/connection-name'
  import FormField from './FormField.vue'
  import ColorPickerInput from '../interactions/ColorPickerInput.vue'
  import { useTabsStore } from '../../stores/tabs'
  import { useConnectionsStore } from '../../stores/connections'

  const kubectlStore = useKubectlStore()
  const tabsStore = useTabsStore()
  const connectionsStore = useConnectionsStore()
  const emit = defineEmits(['done'])
  const props = withDefaults(
    defineProps<{
      id?: number
      bindToCurrentTab?: boolean
    }>(),
    {
      id: undefined,
      bindToCurrentTab: true,
    }
  )
  const contexts = ref<string[]>([])
  const namespaces = ref<string[]>([])
  const errorResponse = ref<unknown>(null)
  const loadingContexts = ref(false)
  const loadingNamespaces = ref(false)
  const lastFailedAction = ref<'getContexts' | 'getNamespaces' | null>(null)

  const form: Ref<ConnectionConfig> = ref({
    type: 'kubectl',
    id: Date.now(),
    name: '',
    color: 'rose',
    context: '',
    namespace: '',
    pod: '',
    path: '',
    php: undefined,
    client_path: undefined,
  })

  onMounted(() => {
    events.addEventListener('client.action.reply', actionReply)
    getContexts()
    if (props.id) {
      const connection = kubectlStore.getConnection(props.id)
      if (connection) {
        form.value = { ...connection }
        getNamespaces()
      }
    }
  })

  const getContexts = () => {
    errorResponse.value = null
    lastFailedAction.value = null
    loadingContexts.value = true
    window.ipcRenderer.send('client.action', {
      type: 'getContexts',
      connection: { ...form.value },
    })
  }

  const getNamespaces = () => {
    errorResponse.value = null
    lastFailedAction.value = null
    loadingNamespaces.value = true
    window.ipcRenderer.send('client.action', {
      type: 'getNamespaces',
      connection: { ...form.value },
    })
  }

  const retryFailedAction = () => {
    if (lastFailedAction.value === 'getNamespaces' && form.value.context) {
      getNamespaces()
      return
    }
    getContexts()
  }

  const save = async () => {
    const existing = props.id ? kubectlStore.getConnection(props.id) : undefined
    const payload: ConnectionConfig = {
      ...form.value,
      name: getKubectlConnectionDisplayName(form.value),
      tab_id: props.id
        ? (existing?.tab_id ?? form.value.tab_id ?? null)
        : props.bindToCurrentTab
          ? (tabsStore.current?.id ?? null)
          : null,
    }
    await kubectlStore.upsertConnection(payload)
    await connectionsStore.reload()
    emit('done')
  }

  defineExpose({ save })

  const actionReply = (e: any) => {
    const reply = e.detail as ActionReply
    if (reply.type !== 'getContexts' && reply.type !== 'getNamespaces') {
      return
    }
    if (reply.type === 'getContexts') {
      loadingContexts.value = false
    }
    if (reply.type === 'getNamespaces') {
      loadingNamespaces.value = false
    }
    if (reply.error) {
      errorResponse.value = reply.error
      lastFailedAction.value = reply.type
      return
    }

    errorResponse.value = null
    lastFailedAction.value = null

    if (reply.type === 'getContexts') {
      contexts.value = reply.result || []
    }

    if (reply.type === 'getNamespaces') {
      namespaces.value = reply.result || []
    }
  }

  onBeforeUnmount(() => {
    events.removeEventListener('client.action.reply', actionReply)
  })
</script>

<template>
  <div class="mt-3 w-full mx-auto">
    <form class="mx-auto space-y-3">
      <FormField label="Name">
        <div class="flex gap-3 items-center justify-between">
          <TextInput class="w-full" id="name" v-model="form.name" data-autofocus placeholder="production-server" />
          <ColorPickerInput v-model="form.color" />
        </div>
      </FormField>
      <FormField label="Context" divider>
        <div class="flex gap-2 items-center">
          <div class="w-full">
            <SelectInput id="context" v-model="form.context" placeholder="Select context" @change="getNamespaces()">
              <option v-for="context in contexts" :value="context" :key="`context-${context}`">{{ context }}</option>
            </SelectInput>
          </div>
          <SecondaryButton
            type="button"
            v-tippy="{ content: 'Refresh contexts' }"
            :disabled="loadingContexts"
            @click="getContexts"
          >
            <ArrowPathIcon class="size-4" :class="{ 'animate-spin': loadingContexts }" />
          </SecondaryButton>
        </div>
      </FormField>
      <FormField label="Namespace" divider>
        <SelectInput
          id="namespace"
          v-model="form.namespace"
          :placeholder="loadingNamespaces ? 'Loading namespaces…' : 'Select namespace'"
        >
          <option v-for="namespace in namespaces" :value="namespace" :key="`namespace-${namespace}`">
            {{ namespace }}
          </option>
        </SelectInput>
      </FormField>
      <FormField label="Working Directory" divider>
        <TextInput class="w-full" id="path" v-model="form.path" placeholder="/var/www" />
      </FormField>
    </form>
    <ErrorBanner v-if="errorResponse" :error="errorResponse" class="mt-3" dismissible @dismiss="errorResponse = null">
      <template v-if="lastFailedAction" #actions>
        <button
          type="button"
          class="text-[11px] font-medium text-red-600/80 dark:text-red-300/80 hover:text-red-600 dark:hover:text-red-200 underline underline-offset-2 cursor-pointer transition"
          @click="retryFailedAction"
        >
          Retry
        </button>
      </template>
    </ErrorBanner>
  </div>
</template>

<style scoped></style>
