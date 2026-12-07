// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DockerProjectView from './DockerProjectView.vue'
import { ConnectionConfig } from '../../types/docker.type'

const state = reactive<{
  connections: ConnectionConfig[]
}>({
  connections: [],
})

const openModal = vi.fn()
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
vi.mock('../stores/docker', () => ({
  useDockerStore: () => ({
    connections: state.connections,
    upsertConnection: vi.fn(),
    remove: vi.fn(),
  }),
}))
vi.mock('../stores/ssh', () => ({
  useSSHStore: () => ({
    getConnection: () => ({ id: 99, name: 'prod-ssh' }),
  }),
}))
vi.mock('../stores/connections', () => ({
  useConnectionsStore: () => ({
    reload: vi.fn(),
  }),
}))
vi.mock('../stores/tabs', () => ({
  useTabsStore: () => ({
    addTab: vi.fn(() => ({ id: 1 })),
    updateTab: vi.fn(),
  }),
}))
vi.mock('../stores/settings', () => ({
  useSettingsStore: () => ({ colors: {} }),
}))

const DockerConnectModalStub = defineComponent({
  setup: (_props, { expose }) => {
    expose({ openModal, closeModal: vi.fn() })
    return () => h('div', { class: 'docker-connect-modal-stub' })
  },
})

describe('DockerProjectView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.connections = []
  })

  it('shows EmptyState and opens Add Connection modal when clicking Add connection', async () => {
    const wrapper = mount(DockerProjectView, {
      global: {
        directives: { tippy: () => {} },
        stubs: {
          DockerConnectModal: DockerConnectModalStub,
        },
      },
    })

    expect(wrapper.text()).toContain('No connections yet')
    const addButton = wrapper.findAll('button').find(b => b.text().trim() === 'Add connection')
    expect(addButton).toBeDefined()
    await addButton!.trigger('click')
    expect(openModal).toHaveBeenCalledTimes(1)
  })

  it('lists saved Docker connections and connects on click', async () => {
    state.connections = [
      {
        type: 'docker',
        id: 42,
        name: 'laravel-app',
        container_id: 'abc123',
        container_name: 'laravel-app',
        working_directory: '/var/www/html',
        php_version: '8.3',
        php_path: '/usr/local/bin/php',
        client_path: '/tmp/client-8.3.phar',
        ssh_id: 99,
        user: 'sail',
      },
    ]

    const wrapper = mount(DockerProjectView, {
      global: {
        directives: { tippy: () => {} },
        stubs: {
          DockerConnectModal: DockerConnectModalStub,
        },
      },
    })

    expect(wrapper.text()).toContain('laravel-app')
    expect(wrapper.text()).toContain('prod-ssh')
    expect(wrapper.text()).toContain('/var/www/html')
    expect(wrapper.text()).toContain('sail')

    const connectBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Connect')
    expect(connectBtn).toBeDefined()
    await connectBtn!.trigger('click')
    expect(send).toHaveBeenCalledWith('client.connect', {
      connection: expect.objectContaining({
        id: 42,
        container_name: 'laravel-app',
        ssh: { id: 99, name: 'prod-ssh' },
      }),
      data: {
        state: 'connect-docker-project',
        setup: true,
      },
    })
  })
})
