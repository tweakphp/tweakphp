// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GeneralSettings from './GeneralSettings.vue'

const mockSettingsStore = reactive({
  settings: {
    version: '0.15.0',
    php: '/usr/bin/php',
    theme: 'dracula',
    languageServer: 'intelephense',
    releaseChannel: 'default' as 'default' | 'preview',
    intelephenseLicenseKey: '',
    queryLog: false,
    dockerKubectlExecutionTimeoutSeconds: 60,
  },
  themes: ['dracula', 'nord'],
  colors: {
    backgroundDark: '#111',
    background: '#222',
    backgroundLight: '#2a2a2a',
    foreground: '#fff',
    border: '#333',
  },
  update: vi.fn(),
})

const mockUpdateStore = reactive({
  update: undefined as any,
  checking: false,
  downloading: false,
  downloadProgress: {
    percent: 0,
    transferred: 0,
    total: 0,
    bytesPerSecond: 0,
  },
  setChecking: vi.fn((val: boolean) => {
    mockUpdateStore.checking = val
  }),
  setDownloading: vi.fn((val: boolean) => {
    mockUpdateStore.downloading = val
  }),
  resetDownloadProgress: vi.fn(),
  clearUpdate: vi.fn(() => {
    mockUpdateStore.update = undefined
  }),
  isUpdateAvailable: vi.fn(() => false),
})

const mockIpcRenderer = {
  on: vi.fn(),
  once: vi.fn(),
  removeListener: vi.fn(),
  send: vi.fn(),
  invoke: vi.fn(),
}

vi.mock('../../stores/settings', () => ({
  useSettingsStore: () => mockSettingsStore,
}))

vi.mock('../../stores/update', () => ({
  useUpdateStore: () => mockUpdateStore,
}))

vi.mock('../../stores/update.ts', () => ({
  useUpdateStore: () => mockUpdateStore,
}))

vi.mock('../../stores/settings.ts', () => ({
  useSettingsStore: () => mockSettingsStore,
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
}))

describe('GeneralSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSettingsStore.settings.releaseChannel = 'default'
    mockUpdateStore.downloading = false
    mockUpdateStore.checking = false
    mockUpdateStore.update = { version: '0.15.1' }
    vi.stubGlobal('ipcRenderer', mockIpcRenderer)
    vi.stubGlobal('platformInfo', {
      isDev: () => false,
    })
    Object.assign(window, {
      ipcRenderer: mockIpcRenderer,
      platformInfo: {
        isDev: () => false,
      },
    })
  })

  it('renders release channel options and triggers update check when changed', async () => {
    const wrapper = mount(GeneralSettings, {
      global: {
        directives: {
          tippy: {},
        },
        stubs: {
          ChangelogModal: true,
        },
      },
    })

    const select = wrapper.find('#release-channel')
    expect(select.exists()).toBe(true)
    expect(select.text()).toContain('Default (Stable)')
    expect(select.text()).toContain('Preview (Pre-release)')

    await select.setValue('preview')

    expect(mockSettingsStore.settings.releaseChannel).toBe('preview')
    expect(mockSettingsStore.update).toHaveBeenCalledTimes(1)
    expect(mockUpdateStore.clearUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdateStore.setChecking).toHaveBeenCalledWith(true)
    expect(mockIpcRenderer.send).toHaveBeenCalledWith('update.check', 'preview')

    wrapper.unmount()
  })

  it('disables release channel selector while an update is downloading', () => {
    mockUpdateStore.downloading = true

    const wrapper = mount(GeneralSettings, {
      global: {
        directives: {
          tippy: {},
        },
        stubs: {
          ChangelogModal: true,
        },
      },
    })

    const select = wrapper.find('#release-channel')
    expect((select.element as HTMLSelectElement).disabled).toBe(true)

    wrapper.unmount()
  })
})
