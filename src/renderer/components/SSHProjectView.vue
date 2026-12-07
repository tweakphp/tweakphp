<script setup lang="ts">
  import { onBeforeUnmount, onMounted } from 'vue'
  import { ArrowPathIcon, ServerIcon } from '@heroicons/vue/24/outline'
  import { useSSHStore } from '../stores/ssh'
  import { useConnectionsStore } from '../stores/connections'
  import { useTabsStore } from '../stores/tabs'
  import { useConnectionView } from '../composables/useConnectionView'
  import PrimaryButton from './PrimaryButton.vue'
  import SecondaryButton from './SecondaryButton.vue'
  import Divider from './Divider.vue'
  import EmptyState from './EmptyState.vue'
  import AutoScrollText from './AutoScrollText.vue'
  import RowActions from './interactions/RowActions.vue'
  import ErrorBanner from './ErrorBanner.vue'
  import SSHConnectModal from './modals/SSHConnectModal.vue'
  import events from '../events'
  import { ConnectReply } from '../../types/client.type'
  import { ConnectionConfig } from '../../types/ssh.type'
  import { getSSHConnectionDisplayName } from '../../shared/connection-name'
  import { openRemoteProjectTab } from '../utils/remote-project'

  const sshStore = useSSHStore()
  const connectionsStore = useConnectionsStore()
  const tabsStore = useTabsStore()

  const emit = defineEmits(['opened'])

  const { connectModal, connecting, editId, error, clearError, add, edit, remove } = useConnectionView({
    store: sshStore,
    connectState: 'connect-ssh',
    emit: (event: string, ...args: any[]) => {
      if (event === 'connected') {
        void openRemoteProject(args[0] as ConnectionConfig)
      }
      // removed: remote-only tabs bound to a removed connection are left
      // open, the user can link another connection from the toolbar
    },
  })

  const connect = (connection: ConnectionConfig) => {
    clearError()
    connecting.value = connection.id
    window.ipcRenderer.send('client.connect', {
      connection: { ...connection },
      data: {
        state: 'connect-ssh',
        setup: true,
      },
    })
  }

  const openRemoteProject = async (connection: ConnectionConfig) => {
    const displayName = getSSHConnectionDisplayName(connection)
    await openRemoteProjectTab({
      connection,
      name: displayName,
      execution: 'ssh',
      store: sshStore,
      tabsStore,
      connectionsStore,
      sanitize: conn => ({ ...conn, name: displayName }),
    })
    emit('opened')
  }

  // When a new connection is created from the nested "Add connection" modal,
  // connect to it right away so the project opens with a single action.
  const createReplyListener = (e: any) => {
    const reply = e.detail as ConnectReply
    if (reply.data?.state !== 'create-ssh' || !reply.connected) {
      return
    }
    connect(reply.connection as ConnectionConfig)
  }

  onMounted(() => {
    events.addEventListener('client.connect.reply', createReplyListener)
  })

  onBeforeUnmount(() => {
    events.removeEventListener('client.connect.reply', createReplyListener)
  })
</script>

<template>
  <div class="mt-3 w-full mx-auto">
    <div class="flex items-center justify-end">
      <SecondaryButton @click="add"> Add connection </SecondaryButton>
    </div>
    <Divider class="mt-3" />
    <ErrorBanner v-if="error" :error="error" class="mt-3" dismissible @dismiss="clearError" />
    <div class="space-y-3 mt-3">
      <div class="flex items-center justify-between" v-for="connection in sshStore.connections" :key="connection.id">
        <button type="button" class="w-full flex items-start" @click="connect(connection)">
          <ServerIcon
            class="size-4 mt-[1px] shrink-0"
            :class="connection.color ? `text-${connection.color}-500` : ''"
          />
          <div class="flex flex-col ml-2 items-start">
            <p class="text-xs">{{ getSSHConnectionDisplayName(connection) }}</p>
            <p class="text-[10px] opacity-40 mt-[1px] w-[300px] text-left">
              <AutoScrollText>
                {{ connection.username }}@{{ connection.host }}:{{ connection.port }}
                <template v-if="connection.path"> · {{ connection.path }}</template>
              </AutoScrollText>
            </p>
          </div>
        </button>
        <RowActions @edit="edit(connection.id)" @remove="remove(connection.id)">
          <PrimaryButton :disabled="connecting === connection.id" @click="connect(connection)">
            <ArrowPathIcon v-if="connecting === connection.id" class="w-4 h-4 animate-spin mr-1" />
            Connect
          </PrimaryButton>
        </RowActions>
      </div>
      <EmptyState v-if="Object.values(sshStore.connections).length === 0" title="No connections yet" bordered>
        <template #icon>
          <ServerIcon class="size-5" />
        </template>
        <span class="opacity-60">Click the </span>
        <button
          type="button"
          class="font-medium text-primary-500 hover:text-primary-400 hover:underline underline-offset-2 cursor-pointer transition"
          @click="add"
        >
          Add connection
        </button>
        <span class="opacity-60"> button to add one.</span>
      </EmptyState>
    </div>
  </div>
  <SSHConnectModal ref="connectModal" :id="editId" :bind-to-current-tab="false" />
</template>

<style scoped></style>
