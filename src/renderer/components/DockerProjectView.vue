<script setup lang="ts">
  import { ArrowPathIcon } from '@heroicons/vue/24/outline'
  import { useDockerStore } from '../stores/docker'
  import { useSSHStore } from '../stores/ssh'
  import { useConnectionsStore } from '../stores/connections'
  import { useTabsStore } from '../stores/tabs'
  import { useConnectionView } from '../composables/useConnectionView'
  import PrimaryButton from './PrimaryButton.vue'
  import SecondaryButton from './SecondaryButton.vue'
  import Divider from './Divider.vue'
  import EmptyState from './EmptyState.vue'
  import ErrorBanner from './ErrorBanner.vue'
  import DockerIcon from './icons/DockerIcon.vue'
  import AutoScrollText from './AutoScrollText.vue'
  import RowActions from './interactions/RowActions.vue'
  import DockerConnectModal from './modals/DockerConnectModal.vue'
  import router from '../router'
  import { ConnectionConfig } from '../../types/docker.type'

  const dockerStore = useDockerStore()
  const sshStore = useSSHStore()
  const connectionsStore = useConnectionsStore()
  const tabsStore = useTabsStore()

  const emit = defineEmits(['opened'])

  const { connectModal, connecting, editId, error, clearError, add, edit, remove } = useConnectionView({
    store: dockerStore,
    connectState: 'connect-docker-project',
    emit: (event: string, ...args: any[]) => {
      if (event === 'connected') {
        void openRemoteProject(args[0] as ConnectionConfig)
      }
      // removed: remote-only tabs bound to a removed connection are left
      // open, the user can link another connection from the toolbar
    },
  })

  const hostLabel = (connection: ConnectionConfig): string => {
    if (!connection.ssh_id) {
      return 'Local'
    }
    return sshStore.getConnection(connection.ssh_id)?.name || 'SSH'
  }

  const connect = (connection: ConnectionConfig) => {
    clearError()
    connecting.value = connection.id
    const payloadConnection: ConnectionConfig = { ...connection }
    if (payloadConnection.ssh_id) {
      payloadConnection.ssh = sshStore.getConnection(payloadConnection.ssh_id)
    }
    window.ipcRenderer.send('client.connect', {
      connection: JSON.parse(JSON.stringify(payloadConnection)),
      data: {
        state: 'connect-docker-project',
        setup: true,
      },
    })
  }

  const openRemoteProject = async (connection: ConnectionConfig) => {
    const tab = tabsStore.addTab({
      type: 'code',
      name: connection.name || connection.container_name,
      execution: 'docker',
      connectionId: String(connection.id),
    })
    // Connections are atomic to a project: persist the docker config for
    // this project and link it via connection_id
    const clean: ConnectionConfig = {
      ...connection,
      ssh: undefined,
      name: connection.name || connection.container_name,
      tab_id: tab.id,
    }
    await dockerStore.upsertConnection(clean)
    await connectionsStore.reload()
    tab.connection_id = String(clean.id)
    tabsStore.updateTab(tab)
    router.push({ name: 'code', params: { id: tab.id } })
    emit('opened')
  }

  // When a new connection is created from the "Add connection" modal,
  // open the remote project right away (setup already completed in the modal).
  const onModalConnected = (connection: ConnectionConfig) => {
    if (!editId.value) {
      void openRemoteProject(connection)
    }
  }
</script>

<template>
  <div class="mt-3 w-full mx-auto">
    <div class="flex items-center justify-end">
      <SecondaryButton @click="add"> Add connection </SecondaryButton>
    </div>
    <Divider class="mt-3" />
    <ErrorBanner v-if="error" :error="error" class="mt-3" dismissible @dismiss="clearError" />
    <div class="space-y-3 mt-3">
      <div class="flex items-center justify-between" v-for="connection in dockerStore.connections" :key="connection.id">
        <button type="button" class="w-full flex items-start" @click="connect(connection)">
          <DockerIcon class="size-4 mt-[1px] shrink-0 text-green-500" />
          <div class="flex flex-col ml-2 items-start">
            <p class="text-xs">{{ connection.name || connection.container_name }}</p>
            <p class="text-[10px] opacity-40 mt-[1px] truncate w-[300px] text-left">
              {{ hostLabel(connection) }} · {{ connection.working_directory }}
              <AutoScrollText v-if="connection.user"> · {{ connection.user }} </AutoScrollText>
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
      <EmptyState v-if="dockerStore.connections.length === 0" title="No connections yet" bordered>
        <template #icon>
          <DockerIcon class="size-5" />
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
  <DockerConnectModal
    ref="connectModal"
    :id="editId"
    :prefill-from-current-tab="false"
    :title="editId ? 'Edit Connection' : 'Add Connection'"
    @connected="onModalConnected"
  />
</template>

<style scoped></style>
