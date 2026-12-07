// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import events from '../events'
import SSHProjectView from './SSHProjectView.vue'
import { ConnectionConfig } from '../../types/ssh.type'

const state = reactive<{
  connections: ConnectionConfig[]
}>({
  connections: [],
})

const addTab = vi.fn(() => ({ id: 101 }))
const upsertConnection = vi.fn(async () => {})
const reloadConnections = vi.fn(async () => [])
const persistTabs = vi.fn(async () => {})
const findTab = vi.fn(() => null)
const send = vi.fn()

;(window as any).ipcRenderer = {
  send,
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
)

vi.mock('../router', () => ({ default: { push: vi.fn() } }))
vi.mock('../stores/ssh', () => ({
  useSSHStore: () => ({
    connections: state.connections,
    upsertConnection,
    remove: vi.fn(),
  }),
}))
vi.mock('../stores/connections', () => ({
  useConnectionsStore: () => ({
    reload: reloadConnections,
  }),
}))
vi.mock('../stores/tabs', () => ({
  useTabsStore: () => ({
    addTab,
    findTab,
    persistTabs,
  }),
}))
vi.mock('../stores/settings', () => ({
  useSettingsStore: () => ({ colors: {} }),
}))

const SSHConnectModalStub = defineComponent({
  setup: (_props, { expose }) => {
    expose({ openModal: vi.fn(), closeModal: vi.fn() })
    return () => h('div')
  },
})

describe('SSHProjectView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.connections = []
  })

  it('uses username@host as the display and tab name when an SSH connection has no name', async () => {
    const connection: ConnectionConfig = {
      type: 'ssh',
      id: 55,
      name: '',
      color: 'rose',
      host: '192.168.1.50',
      port: 22,
      username: 'ubuntu',
      auth_type: 'key',
      privateKey: '/home/ubuntu/.ssh/id_rsa',
      path: '/var/www/app',
    }
    state.connections = [connection]

    const wrapper = mount(SSHProjectView, {
      global: {
        directives: { tippy: () => {} },
        stubs: {
          SSHConnectModal: SSHConnectModalStub,
        },
      },
    })

    expect(wrapper.text()).toContain('ubuntu@192.168.1.50')

    events.dispatchEvent(
      new CustomEvent('client.connect.reply', {
        detail: {
          connected: true,
          connection,
          data: { state: 'connect-ssh' },
        },
      })
    )
    await vi.waitFor(() => {
      expect(addTab).toHaveBeenCalledWith({
        type: 'code',
        name: 'ubuntu@192.168.1.50',
        execution: 'ssh',
        connectionId: '55',
      })
      expect(upsertConnection).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: 'ubuntu@192.168.1.50', tab_id: 101 })
      )
    })
  })
})
