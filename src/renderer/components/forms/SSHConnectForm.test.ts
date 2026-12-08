// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SSHConnectForm from './SSHConnectForm.vue'

const invoke = vi.fn()
const send = vi.fn()

;(window as any).ipcRenderer = {
  send,
  invoke,
  on: vi.fn(),
  removeListener: vi.fn(),
}

;(window as any).platformInfo = {
  getPlatform: () => 'win32',
}

vi.mock('../../stores/ssh', () => ({
  useSSHStore: () => ({
    connecting: false,
    setConnecting: vi.fn(),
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

describe('SSHConnectForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('populates Private Key Path from the native file picker and keeps existing value on cancel', async () => {
    const wrapper = mount(SSHConnectForm, {
      global: {
        directives: { tippy: () => {} },
      },
    })

    const browseButton = wrapper.get('button[aria-label="Browse private key file"]')

    invoke.mockResolvedValueOnce('C:\\keys\\ed25519-v3.ppk')
    await browseButton.trigger('click')
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('source.pickFile', { defaultPath: undefined })
    expect((wrapper.get('#key').element as HTMLInputElement).value).toBe('C:\\keys\\ed25519-v3.ppk')

    invoke.mockResolvedValueOnce(null)
    await browseButton.trigger('click')
    await flushPromises()

    expect(invoke).toHaveBeenLastCalledWith('source.pickFile', { defaultPath: 'C:\\keys\\ed25519-v3.ppk' })
    expect((wrapper.get('#key').element as HTMLInputElement).value).toBe('C:\\keys\\ed25519-v3.ppk')
    expect(wrapper.get('[role="status"]').text()).toContain('OpenSSH, PEM, and PuTTY (.ppk) keys are supported')
  })
})
