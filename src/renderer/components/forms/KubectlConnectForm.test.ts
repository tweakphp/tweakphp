// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import events from '../../events'
import KubectlConnectForm from './KubectlConnectForm.vue'

const send = vi.fn()
const alertSpy = vi.fn()

vi.stubGlobal('alert', alertSpy)
;(window as any).ipcRenderer = {
  send,
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}

vi.mock('../../stores/kubectl', () => ({
  useKubectlStore: () => ({
    getConnection: vi.fn(),
    upsertConnection: vi.fn(),
  }),
}))
vi.mock('../../stores/connections', () => ({
  useConnectionsStore: () => ({
    reload: vi.fn(),
  }),
}))
vi.mock('../../stores/tabs', () => ({
  useTabsStore: () => ({
    current: null,
  }),
}))
vi.mock('../../stores/settings', () => ({
  useSettingsStore: () => ({
    colors: {
      background: '#111',
      backgroundLight: '#222',
      border: '#333',
      foreground: '#eee',
    },
  }),
}))

describe('KubectlConnectForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('displays an inline ErrorBanner instead of alert when loading contexts fails and allows retry', async () => {
    const wrapper = mount(KubectlConnectForm, {
      global: {
        directives: { tippy: () => {} },
      },
    })

    expect(send).toHaveBeenCalledWith('client.action', {
      type: 'getContexts',
      connection: expect.any(Object),
    })

    events.dispatchEvent(
      new CustomEvent('client.action.reply', {
        detail: {
          type: 'getContexts',
          error: new Error(
            'Unable to connect to the server: dial tcp 127.0.0.1:64438: connectex: No connection could be made because the target machine actively refused it.'
          ),
        },
      })
    )
    await wrapper.vm.$nextTick()

    expect(alertSpy).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Could not connect to the Kubernetes cluster (127.0.0.1:64438)'
    )

    const retryButton = wrapper.findAll('button').find(b => b.text().trim() === 'Retry')
    expect(retryButton).toBeDefined()
    await retryButton!.trigger('click')

    expect(send).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})
