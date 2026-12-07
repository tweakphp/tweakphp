<script setup lang="ts">
  import TextInput from '../TextInput.vue'
  import SecondaryButton from '../SecondaryButton.vue'
  import { FolderOpenIcon, InformationCircleIcon } from '@heroicons/vue/24/outline'
  import Divider from '../Divider.vue'
  import { computed, onBeforeUnmount, onMounted, Ref, ref } from 'vue'
  import SelectInput from '../SelectInput.vue'
  import { useSSHStore } from '../../stores/ssh'
  import { ConnectionConfig } from '../../../types/ssh.type'
  import events from '../../events'
  import { ConnectReply } from '../../../types/client.type'
  import FormField from './FormField.vue'
  import ColorPickerInput from '../interactions/ColorPickerInput.vue'
  import ErrorBanner from '../ErrorBanner.vue'
  import { getSSHConnectionDisplayName } from '../../../shared/connection-name'

  import { useTabsStore } from '../../stores/tabs'
  import { useConnectionsStore } from '../../stores/connections'

  const platform = window.platformInfo.getPlatform()
  const sshStore = useSSHStore()
  const tabsStore = useTabsStore()
  const connectionsStore = useConnectionsStore()
  const emit = defineEmits(['connected'])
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

  const errorResponse = ref<unknown>(null)

  const form: Ref<ConnectionConfig> = ref({
    type: 'ssh',
    id: Date.now(),
    name: '',
    color: 'rose',
    host: '',
    port: 22,
    username: '',
    auth_type: 'key',
    password: '',
    privateKey: '',
    passphrase: '',
    path: '',
    php: undefined,
    client_path: undefined,
  })

  onMounted(() => {
    events.addEventListener('client.connect.reply', connectReply)
    if (props.id) {
      const connection = sshStore.getConnection(props.id)
      if (connection) {
        form.value = { ...connection }
      }
    }
  })

  onBeforeUnmount(() => {
    events.removeEventListener('client.connect.reply', connectReply)
    sshStore.setConnecting(false)
  })

  const connect = () => {
    errorResponse.value = null
    sshStore.setConnecting(true)
    window.ipcRenderer.send('client.connect', {
      connection: { ...form.value },
      data: {
        state: props.id ? 'edit-ssh' : 'create-ssh',
        setup: true,
      },
    })
  }

  const connectReply = async (e: any) => {
    const reply = e.detail as ConnectReply
    if (reply.data?.state === 'create-ssh') {
      sshStore.setConnecting(false)
      if (reply.connected) {
        errorResponse.value = null
        // Connections are atomic to a project: tag the new connection with
        // the current project only when created from an existing project's toolbar.
        reply.connection.name = getSSHConnectionDisplayName(reply.connection)
        reply.connection.tab_id = props.bindToCurrentTab ? (tabsStore.current?.id ?? null) : null
        await sshStore.upsertConnection(reply.connection)
        await connectionsStore.reload()
        emit('connected')
      } else if (reply.error) {
        errorResponse.value = reply.error
      }
    }

    if (reply.data?.state === 'edit-ssh') {
      sshStore.setConnecting(false)
      if (reply.connected) {
        errorResponse.value = null
        reply.connection.name = getSSHConnectionDisplayName(reply.connection)
        await sshStore.upsertConnection(reply.connection)
        await connectionsStore.reload()
        emit('connected')
      } else if (reply.error) {
        errorResponse.value = reply.error
      }
    }
  }

  const browsePrivateKey = async () => {
    const selectedPath = (await window.ipcRenderer.invoke('source.pickFile', {
      defaultPath: form.value.privateKey || undefined,
    })) as string | null
    if (selectedPath) {
      form.value.privateKey = selectedPath
    }
  }

  const connecting = computed(() => sshStore.connecting)

  defineExpose({ connect, connecting })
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
      <FormField label="Host" divider>
        <TextInput class="w-full" id="host" v-model="form.host" placeholder="1.2.3.4" />
      </FormField>
      <FormField label="Port" divider>
        <TextInput class="w-full" id="port" v-model="form.port" />
      </FormField>
      <FormField label="Authentication Type" divider>
        <SelectInput id="auth-type" v-model="form.auth_type" placeholder="Authentication Type">
          <option value="key">Private Key (Recommended)</option>
          <option value="password">Password</option>
        </SelectInput>
      </FormField>
      <FormField label="Username" divider>
        <TextInput class="w-full" id="username" v-model="form.username" />
      </FormField>
      <FormField v-if="form.auth_type === 'password'" label="Password" divider>
        <TextInput class="w-full" id="password" type="password" v-model="form.password" />
      </FormField>
      <FormField v-if="form.auth_type === 'key'" label="Passphrase" divider>
        <TextInput class="w-full" id="passphrase" type="password" v-model="form.passphrase" />
      </FormField>
      <template v-if="form.auth_type === 'key'">
        <FormField label="Private Key Path">
          <div class="flex items-center gap-2">
            <TextInput
              class="min-w-0 flex-1"
              id="key"
              v-model="form.privateKey"
              :placeholder="platform === 'darwin' ? '/Users/username/.ssh/id_rsa' : '/home/username/.ssh/id_rsa'"
            />
            <SecondaryButton
              class="!h-[29px] !w-[29px] !min-w-0 !px-0 shrink-0"
              v-tippy="'Browse private key file'"
              aria-label="Browse private key file"
              @click="browsePrivateKey"
            >
              <FolderOpenIcon class="size-4" />
            </SecondaryButton>
          </div>
        </FormField>
        <div
          role="status"
          class="flex items-center gap-2.5 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs leading-relaxed"
        >
          <InformationCircleIcon class="size-4 shrink-0 text-sky-400" />
          <span class="opacity-90">OpenSSH, PEM, and PuTTY (.ppk) keys are supported</span>
        </div>
        <Divider />
      </template>
      <FormField label="Working Directory" divider>
        <TextInput class="w-full" id="path" v-model="form.path" placeholder="/var/www" />
      </FormField>
    </form>
    <ErrorBanner v-if="errorResponse" :error="errorResponse" class="mt-3" dismissible @dismiss="errorResponse = null" />
  </div>
</template>

<style scoped></style>
