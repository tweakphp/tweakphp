<script lang="ts" setup>
  import {
    ArrowPathIcon,
    BoltIcon,
    BookmarkIcon,
    ChevronDownIcon,
    FolderIcon,
    ServerIcon,
  } from '@heroicons/vue/24/outline'
  import SecondaryButton from './SecondaryButton.vue'
  import DockerIcon from './icons/DockerIcon.vue'
  import KubectlIcon from './icons/KubectlIcon.vue'
  import VaporIcon from './icons/VaporIcon.vue'
  import { useTabsStore } from '../stores/tabs'
  import DropDown from './DropDown.vue'
  import DropDownItem from './DropDownItem.vue'
  import { computed, ComputedRef, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useSettingsStore } from '../stores/settings'
  import { Tab } from '../../types/tab.type'
  import { useSSHStore } from '../stores/ssh'
  import events from '../events'
  import { useKubectlStore } from '../stores/kubectl'
  import { ConnectReply } from '../../types/client.type'
  import { useLoadersStore } from '../stores/loaders'
  import { useVaporStore } from '../stores/vapor.ts'
  import { useConnectionsStore } from '../stores/connections.ts'
  import Divider from './Divider.vue'
  import { useRouter } from 'vue-router'
  import DockerConnectModal from './modals/DockerConnectModal.vue'
  import SSHConnectionsModal from './modals/SSHConnectionsModal.vue'
  import SSHConnectModal from './modals/SSHConnectModal.vue'
  import KubectlConnectionsModal from './modals/KubectlConnectionsModal.vue'
  import KubectlConnectModal from './modals/KubectlConnectModal.vue'
  import SnippetsModal from './modals/SnippetsModal.vue'
  import { useDockerStore } from '../stores/docker.ts'
  import { isRemoteOnly } from '../stores/tabs'
  import { getKubectlConnectionDisplayName, getSSHConnectionDisplayName } from '../../shared/connection-name'

  const tabStore = useTabsStore()
  const settingsStore = useSettingsStore()
  const sshStore = useSSHStore()
  const kubectlStore = useKubectlStore()
  const loadersStore = useLoadersStore()
  const vaporStore = useVaporStore()
  const dockerStore = useDockerStore()
  const connectionsStore = useConnectionsStore()
  const router = useRouter()
  const dockerModal = ref()
  const sshModal = ref()
  const sshEditModal = ref()
  const kubectlModal = ref()
  const kubectlEditModal = ref()
  const snippetsModal = ref()
  const tab: ComputedRef<Tab | null> = computed(() => tabStore.getCurrent())
  const connecting = ref('')

  onMounted(() => {
    events.addEventListener('client.connect.reply', connectReply)
  })

  onBeforeUnmount(() => {
    events.removeEventListener('client.connect.reply', connectReply)
  })

  const connect = (execution: string) => {
    if (!tabStore.current) {
      return
    }

    if (execution !== 'vapor') {
      vaporStore.removeEnvironment(tabStore.current.id)
    }

    connecting.value = execution
    let connection = tabStore.getConnectionConfig(tabStore.current, execution)
    if (!connection) {
      connecting.value = ''
      return
    }
    window.ipcRenderer.send('client.connect', {
      connection: JSON.parse(JSON.stringify(connection)),
      data: {
        state: 'reconnect',
        setup: true,
      },
    })
  }

  const connectReply = async (e: any) => {
    const reply = e.detail as ConnectReply
    if (reply.data?.state !== 'reconnect') {
      return
    }
    let execution = connecting.value
    connecting.value = ''
    if (reply.error) {
      alert(reply.error)
      return
    }
    if (!tabStore.current) {
      return
    }

    // Re-persist the enriched connection (php / client_path detected during
    // connect) so the discovered values survive restarts
    if (execution === 'ssh' && reply.connection?.id) {
      sshStore.updateConnection(reply.connection.id, reply.connection)
    }
    if (execution === 'kubectl' && reply.connection?.id) {
      kubectlStore.updateConnection(reply.connection.id, reply.connection)
    }
    if (execution === 'docker' && reply.connection?.container_name) {
      const connected = reply.connection
      connected.ssh = undefined
      // Connections are atomic to a project: match only this project's own
      const match = dockerStore.connections.find(
        c =>
          c.tab_id === tabStore.current?.id &&
          c.container_name === connected.container_name &&
          String(c.ssh_id ?? 0) === String(connected.ssh_id ?? 0) &&
          c.working_directory === connected.working_directory
      )
      connected.id = match?.id ?? Date.now()
      connected.name = connected.container_name
      connected.tab_id = tabStore.current.id
      await dockerStore.upsertConnection(connected)
      await connectionsStore.reload()
      tabStore.current.connection_id = String(connected.id)
    }
    if (execution === 'local') {
      tabStore.current.connection_id = null
    }

    tabStore.current.execution = execution
    tabStore.updateTab(tabStore.current)
  }

  const remoteConnected = (type: 'ssh' | 'kubectl', config: { id: number }) => {
    if (!tabStore.current) return
    tabStore.current.execution = type
    tabStore.current.connection_id = String(config.id)
    tabStore.updateTab(tabStore.current)
  }

  const remoteRemoved = (id: number) => {
    if (!tabStore.current) return
    if (String(tabStore.current.connection_id) === String(id)) {
      // remote-only projects have no local counterpart to fall back to:
      // keep the tab open and bound, the user can link another connection
      if (isRemoteOnly(tabStore.current)) {
        return
      }
      tabStore.current.execution = 'local'
      tabStore.current.connection_id = null
      tabStore.updateTab(tabStore.current)
    }
  }

  // Connections are atomic to a project: dropdowns list only the project's own
  const dockerSavedConnections = computed(() => dockerStore.connections.filter(c => c.tab_id === tabStore.current?.id))
  const sshSavedConnections = computed(() => sshStore.connections.filter(c => c.tab_id === tabStore.current?.id))
  const kubectlSavedConnections = computed(() =>
    kubectlStore.connections.filter(c => c.tab_id === tabStore.current?.id)
  )

  // Resolve the project's active connection by connection_id (single source of truth)
  const activeConnection = computed(() =>
    tabStore.current?.connection_id ? connectionsStore.getConnection(tabStore.current.connection_id) : undefined
  )
  const activeConnectionId = computed(() => {
    const id = activeConnection.value?.id
    if (typeof id === 'number') return id
    if (id != null && !Number.isNaN(Number(id))) return Number(id)
    return undefined
  })
  const editRemoteConnection = () => {
    if (!tab.value) return
    if (tab.value.execution === 'docker') {
      dockerModal.value?.openModal()
      return
    }
    if (tab.value.execution === 'ssh') {
      if (activeConnectionId.value !== undefined) {
        sshEditModal.value?.openModal()
      } else {
        sshModal.value?.openModal()
      }
      return
    }
    if (tab.value.execution === 'kubectl') {
      if (activeConnectionId.value !== undefined) {
        kubectlEditModal.value?.openModal()
      } else {
        kubectlModal.value?.openModal()
      }
    }
  }
  const activeSshName = computed(() =>
    activeConnection.value?.type === 'ssh' ? getSSHConnectionDisplayName(activeConnection.value) : undefined
  )
  const activeKubectlName = computed(() =>
    activeConnection.value?.type === 'kubectl' ? getKubectlConnectionDisplayName(activeConnection.value) : undefined
  )
  const activeDockerName = computed(() =>
    activeConnection.value?.type === 'docker' ? activeConnection.value.container_name : undefined
  )

  const isRemoteProject = computed(() => isRemoteOnly(tab.value))

  const remoteConnectionName = computed(() => {
    if (!tab.value) return ''
    if (tab.value.execution === 'docker') return activeDockerName.value || tab.value.name || 'Docker'
    if (tab.value.execution === 'ssh') return activeSshName.value || tab.value.name || 'SSH'
    if (tab.value.execution === 'kubectl') return activeKubectlName.value || tab.value.name || 'Kubernetes'
    if (tab.value.execution === 'vapor' && vaporConfig.value?.environment) {
      return capitalize(vaporConfig.value.environment)
    }
    return tab.value.name
  })

  const remoteConnectionType = computed(() => {
    if (!tab.value) return ''
    switch (tab.value.execution) {
      case 'docker':
        return 'Docker'
      case 'ssh':
        return 'SSH'
      case 'kubectl':
        return 'Kubernetes'
      case 'vapor':
        return 'Vapor'
      default:
        return capitalize(tab.value.execution)
    }
  })

  const connectDockerSaved = (id: number) => {
    const connection = dockerStore.getConnection(id)
    if (!connection || !tabStore.current) return
    tabStore.current.connection_id = String(connection.id)
    tabStore.current.execution = 'docker'
    tabStore.updateTab(tabStore.current)
    connect('docker')
  }

  const connectSshSaved = (id: number) => {
    const connection = sshStore.getConnection(id)
    if (!connection || !tabStore.current) return
    tabStore.current.connection_id = String(connection.id)
    tabStore.current.execution = 'ssh'
    tabStore.updateTab(tabStore.current)
    connect('ssh')
  }

  const connectKubectlSaved = (id: number) => {
    const connection = kubectlStore.getConnection(id)
    if (!connection || !tabStore.current) return
    tabStore.current.connection_id = String(connection.id)
    tabStore.current.execution = 'kubectl'
    tabStore.updateTab(tabStore.current)
    connect('kubectl')
  }

  const vaporConfig = computed(() => vaporStore.getConnectionConfig(tabStore?.current?.id))

  const vaporConnected = (environment: string) => {
    if (!tabStore.current) return
    tabStore.current.execution = 'vapor'
    tabStore.current.connection_id = String(tabStore.current.id)
    tabStore.updateTab(tabStore.current)
    if (tab.value?.id) {
      vaporStore.setEnvironment(tabStore.current.id, environment)
    }
  }

  const vaporRemoved = () => {
    if (!tabStore.current) return
    tabStore.current.execution = 'local'
    tabStore.current.connection_id = null
    vaporStore.removeEnvironment(tabStore.current.id)
    tabStore.updateTab(tabStore.current)
  }

  function capitalize(str: string) {
    return str.charAt(0).toUpperCase() + str.slice(1)
  }

  const updateLoader = (name?: string) => {
    if (!tabStore.current) {
      return
    }

    tabStore.current.loader = name || ''
    tabStore.updateTab(tabStore.current)
  }
</script>

<template>
  <div class="flex items-center gap-1" v-if="tab">
    <!-- snippets -->
    <SecondaryButton without-border class="!px-2 h-6" @click="snippetsModal.openModal()">
      <BookmarkIcon class="size-4 mr-1" />
      <span class="text-xs">Snippets</span>
    </SecondaryButton>

    <!-- local: not available for remote-only projects (no local code) -->
    <SecondaryButton
      v-if="!isRemoteProject"
      without-border
      class="!px-2 h-6"
      @click="connect('local')"
      v-tippy="{ content: 'Connect to local', placement: 'bottom' }"
    >
      <ArrowPathIcon v-if="connecting === 'local'" class="size-4 mr-1 animate-spin" />
      <FolderIcon
        v-else
        class="size-4 mr-1"
        :class="{ '!text-green-500': tabStore.getCurrent()?.execution === 'local' }"
      />
      <span class="text-xs">Local</span>
    </SecondaryButton>

    <template v-if="!isRemoteProject && tab.path !== settingsStore.settings.laravelPath">
      <!-- docker -->
      <DropDown>
        <template v-slot:trigger>
          <SecondaryButton without-border class="!px-2 h-6">
            <ArrowPathIcon v-if="connecting === 'docker'" class="size-4 mr-1 animate-spin" />
            <DockerIcon
              v-else
              class="size-4 mr-1"
              :class="{ '!text-green-500': tabStore.getCurrent()?.execution === 'docker' }"
            />
            <span class="text-xs max-w-[150px] truncate">
              <template v-if="tabStore.getCurrent()?.execution === 'docker' && activeDockerName">
                {{ activeDockerName }}
              </template>
              <template v-else> Docker </template>
            </span>
            <ChevronDownIcon class="size-4 ml-1" />
          </SecondaryButton>
        </template>
        <div>
          <DropDownItem
            v-if="tabStore.getCurrent()?.execution === 'docker' && activeDockerName"
            @click="connect('docker')"
            class="truncate"
          >
            {{ activeDockerName }}
          </DropDownItem>
          <template v-for="conn in dockerSavedConnections" :key="`docker-${conn.id}`">
            <DropDownItem
              v-if="String(conn.id) !== tabStore.getCurrent()?.connection_id"
              @click="connectDockerSaved(conn.id)"
              class="truncate"
            >
              {{ conn.container_name }}
            </DropDownItem>
          </template>
          <DropDownItem @click="dockerModal.openModal()"> Connect </DropDownItem>
        </div>
      </DropDown>

      <!-- vapor -->
      <DropDown>
        <template v-slot:trigger>
          <SecondaryButton without-border class="!px-2 h-6">
            <VaporIcon
              class="size-4 mr-1"
              :class="{ '!text-[#25C4F2]': tabStore.getCurrent()?.execution === 'vapor' }"
            />
            <span class="text-xs max-w-[150px] truncate flex items-center gap-2">
              <span v-if="vaporConfig?.environment">
                {{ capitalize(vaporConfig.environment) }}
              </span>
              <span v-else>Vapor</span>
            </span>
            <ChevronDownIcon class="size-4 ml-1" />
          </SecondaryButton>
        </template>
        <div>
          <template v-for="env in vaporConfig?.environments" :key="env">
            <DropDownItem v-if="vaporConfig?.environment !== env" @click="vaporConnected(env)" class="truncate">
              {{ capitalize(env) }}
            </DropDownItem>
          </template>
          <DropDownItem v-if="vaporConfig?.environments.length == 0">
            <span>No environments found</span>
          </DropDownItem>
          <DropDownItem v-if="vaporConfig?.environment" @click="vaporRemoved()"> Disconnect </DropDownItem>
        </div>
      </DropDown>

      <!-- ssh -->
      <DropDown>
        <template v-slot:trigger>
          <SecondaryButton without-border class="!px-2 h-6">
            <ArrowPathIcon v-if="connecting === 'ssh'" class="size-4 mr-1 animate-spin" />
            <ServerIcon
              v-else
              class="size-4 mr-1"
              :class="[
                tab.execution === 'ssh' && activeConnection?.type === 'ssh' ? `text-${activeConnection.color}-500` : '',
              ]"
            />
            <div class="text-xs max-w-[150px] truncate">
              <div v-if="tab && tab.execution === 'ssh' && activeSshName">{{ activeSshName }}</div>
              <div v-else>SSH</div>
            </div>
            <ChevronDownIcon class="size-4 ml-1" />
          </SecondaryButton>
        </template>
        <div>
          <template v-for="conn in sshSavedConnections" :key="`ssh-conn-${conn.id}`">
            <DropDownItem
              v-if="String(conn.id) !== tabStore.getCurrent()?.connection_id"
              @click="connectSshSaved(conn.id)"
              class="truncate"
            >
              {{ conn.name }}
            </DropDownItem>
          </template>
          <DropDownItem @click="sshModal.openModal()"> Connect </DropDownItem>
        </div>
      </DropDown>

      <!-- kubectl -->
      <DropDown>
        <template v-slot:trigger>
          <SecondaryButton without-border class="!px-2 h-6">
            <ArrowPathIcon v-if="connecting === 'kubectl'" class="size-4 mr-1 animate-spin" />
            <KubectlIcon
              v-else
              class="size-4 mr-1"
              :class="[
                tab.execution === 'kubectl' && activeConnection?.type === 'kubectl'
                  ? `text-${activeConnection.color}-500`
                  : '',
              ]"
            />
            <div class="text-xs max-w-[150px] truncate">
              <div v-if="tab && tab.execution === 'kubectl' && activeKubectlName">{{ activeKubectlName }}</div>
              <div v-else>Kubernetes</div>
            </div>
            <ChevronDownIcon class="size-4 ml-1" />
          </SecondaryButton>
        </template>
        <div>
          <template v-for="conn in kubectlSavedConnections" :key="`kubectl-conn-${conn.id}`">
            <DropDownItem
              v-if="String(conn.id) !== tabStore.getCurrent()?.connection_id"
              @click="connectKubectlSaved(conn.id)"
              class="truncate"
            >
              {{ conn.name }}
            </DropDownItem>
          </template>
          <DropDownItem @click="kubectlModal.openModal()"> Connect </DropDownItem>
        </div>
      </DropDown>
    </template>

    <!-- loader -->
    <DropDown>
      <template v-slot:trigger>
        <SecondaryButton without-border class="!px-2 h-6">
          <BoltIcon class="size-4 mr-1" :class="{ 'text-primary-500': tab.loader }" />
          <div class="text-xs max-w-[150px] truncate">
            <div v-if="tab && tab.loader">
              {{ tab.loader }}
            </div>
            <div v-else>Loader</div>
          </div>
          <ChevronDownIcon class="size-4 ml-1" />
        </SecondaryButton>
      </template>
      <div>
        <DropDownItem key="loader-default" class="truncate" @click="updateLoader()"> Default </DropDownItem>
        <DropDownItem
          v-for="loader in loadersStore.loaders"
          :key="`loader-${loader.name}`"
          class="truncate"
          @click="updateLoader(loader.name)"
        >
          {{ loader.name }}
        </DropDownItem>
        <Divider class="my-1" />
        <DropDownItem @click="router.push({ name: 'settings', params: { tab: 'loaders' } })">
          Manage Loaders
        </DropDownItem>
      </div>
    </DropDown>

    <!-- remote-only connection info & edit/switch dropdown -->
    <DropDown v-if="isRemoteProject">
      <template v-slot:trigger>
        <SecondaryButton
          without-border
          class="!px-2 h-6"
          v-tippy="{
            content: `${remoteConnectionName} (${remoteConnectionType}) · Change connection`,
            placement: 'bottom',
          }"
        >
          <DockerIcon v-if="tab.execution === 'docker'" class="size-4 mr-1 shrink-0 !text-green-500" />
          <KubectlIcon
            v-else-if="tab.execution === 'kubectl'"
            class="size-4 mr-1 shrink-0"
            :class="activeConnection?.type === 'kubectl' ? `text-${activeConnection.color}-500` : ''"
          />
          <VaporIcon v-else-if="tab.execution === 'vapor'" class="size-4 mr-1 shrink-0 !text-[#25C4F2]" />
          <ServerIcon
            v-else
            class="size-4 mr-1 shrink-0"
            :class="activeConnection?.type === 'ssh' ? `text-${activeConnection.color}-500` : ''"
          />
          <span class="text-xs max-w-[150px] truncate">{{ remoteConnectionName }}</span>
          <ChevronDownIcon class="size-4 ml-1 shrink-0" />
        </SecondaryButton>
      </template>
      <div>
        <DropDownItem v-if="activeConnection && tab.execution !== 'vapor'" @click="editRemoteConnection">
          Edit connection
        </DropDownItem>
        <DropDownItem v-if="tab.execution === 'kubectl'" @click="kubectlModal.openModal()"> Select pod… </DropDownItem>
        <Divider v-if="(activeConnection && tab.execution !== 'vapor') || tab.execution === 'kubectl'" class="my-1" />
        <DropDownItem @click="dockerModal.openModal()"> Connect Docker… </DropDownItem>
        <DropDownItem @click="sshModal.openModal()"> Connect SSH… </DropDownItem>
        <DropDownItem @click="kubectlModal.openModal()"> Connect Kubernetes… </DropDownItem>
      </div>
    </DropDown>

    <!-- other tools -->

    <!-- modals -->
    <DockerConnectModal ref="dockerModal" />
    <SSHConnectionsModal ref="sshModal" @connected="remoteConnected('ssh', $event)" @removed="remoteRemoved($event)" />
    <SSHConnectModal ref="sshEditModal" :id="activeConnectionId" />
    <KubectlConnectionsModal
      ref="kubectlModal"
      @connected="remoteConnected('kubectl', $event)"
      @removed="remoteRemoved($event)"
    />
    <KubectlConnectModal ref="kubectlEditModal" :id="activeConnectionId" />
    <SnippetsModal ref="snippetsModal" />
  </div>
</template>
