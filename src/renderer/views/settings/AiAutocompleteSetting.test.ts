// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { reactive, nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AiAutocompleteSetting from './AiAutocompleteSetting.vue'

const mockSettingsStore = reactive({
  settings: {
    aiStatus: false,
    aiProvider: null as string | null,
    aiModelId: null as string | null,
    aiApiKey: null as string | null,
    aiPromptTemplateGenerateCodeFromComment: '',
    aiPromptTemplateCompleteComment: '',
    aiPromptTemplateCompleteCode: '',
  },
  colors: {
    backgroundDark: '#111',
    background: '#222',
    foreground: '#fff',
    border: '#333',
  },
  update: vi.fn(),
})

vi.mock('../../stores/settings', () => ({
  useSettingsStore: () => mockSettingsStore,
}))

vi.mock('../../composables/useOpenrouter', () => ({
  useOpenRouter: () => ({
    models: [],
    loading: false,
    error: null,
    fetchModels: vi.fn(),
  }),
}))

describe('AiAutocompleteSetting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSettingsStore.settings.aiStatus = false
    mockSettingsStore.settings.aiProvider = null
    mockSettingsStore.settings.aiModelId = null
    mockSettingsStore.settings.aiApiKey = null
    mockSettingsStore.settings.aiPromptTemplateGenerateCodeFromComment = ''
    mockSettingsStore.settings.aiPromptTemplateCompleteComment = ''
    mockSettingsStore.settings.aiPromptTemplateCompleteCode = ''
  })

  it('hides provider, API key, and Customization prompt sections when AI completion is inactive', () => {
    const wrapper = mount(AiAutocompleteSetting)

    expect(wrapper.text()).toContain('AI Completion')
    expect(wrapper.find('#ai-status').exists()).toBe(true)
    expect(wrapper.find('#ai-provider').exists()).toBe(false)
    expect(wrapper.find('#api-key').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Customization prompt')
    expect(wrapper.find('#ai-prompt-template-generate-code-from-comment').exists()).toBe(false)
    expect(wrapper.find('#ai-prompt-template-complete-comment').exists()).toBe(false)
    expect(wrapper.find('#ai-prompt-template-complete-code').exists()).toBe(false)

    wrapper.unmount()
  })

  it('shows provider, API key, and Customization prompt sections when AI completion is active', async () => {
    const wrapper = mount(AiAutocompleteSetting)

    expect(wrapper.find('#ai-provider').exists()).toBe(false)
    expect(wrapper.find('#api-key').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Customization prompt')

    mockSettingsStore.settings.aiStatus = true
    await nextTick()

    expect(wrapper.find('#ai-provider').exists()).toBe(true)
    expect(wrapper.find('#api-key').exists()).toBe(true)
    expect(wrapper.text()).toContain('Customization prompt')
    expect(wrapper.find('#ai-prompt-template-generate-code-from-comment').exists()).toBe(true)
    expect(wrapper.find('#ai-prompt-template-complete-comment').exists()).toBe(true)
    expect(wrapper.find('#ai-prompt-template-complete-code').exists()).toBe(true)

    wrapper.unmount()
  })

  it('shows GitHub Copilot status and device-flow UI and hides API key and prompts when copilot is selected', async () => {
    let onCodeCb: ((data: { userCode: string; verificationUri: string }) => void) | null = null
    const mockCopilotApi = {
      status: vi.fn().mockResolvedValue({
        signedIn: false,
        user: null,
        kind: 'Error',
        busy: false,
        message: null,
      }),
      signIn: vi.fn().mockImplementation(async () => {
        onCodeCb?.({ userCode: 'WXYZ-5678', verificationUri: 'https://github.com/login/device' })
        mockCopilotApi.status.mockResolvedValue({
          signedIn: true,
          user: 'octocat',
          kind: 'Normal',
          busy: false,
          message: null,
        })
        return { success: true, user: 'octocat', error: null }
      }),
      signOut: vi.fn().mockResolvedValue({ success: true }),
      stop: vi.fn().mockResolvedValue({ success: true }),
      onSignInCode: vi.fn(cb => {
        onCodeCb = cb
        return vi.fn()
      }),
      onStatusChanged: vi.fn(() => vi.fn()),
    }
    ;(window as any).copilotApi = mockCopilotApi

    mockSettingsStore.settings.aiStatus = true
    mockSettingsStore.settings.aiProvider = 'copilot'

    const wrapper = mount(AiAutocompleteSetting)
    await nextTick()
    await nextTick()

    expect(wrapper.find('#api-key').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Customization prompt')
    expect(wrapper.text()).toContain('Not signed in')

    const signInButton = wrapper.findAll('button').find(b => b.text().includes('Sign in with GitHub'))
    expect(signInButton).toBeTruthy()
    await signInButton!.trigger('click')
    await nextTick()

    expect(mockCopilotApi.signIn).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Signed in as octocat')

    const signOutButton = wrapper.findAll('button').find(b => b.text().includes('Sign out'))
    expect(signOutButton).toBeTruthy()
    await signOutButton!.trigger('click')
    expect(mockCopilotApi.signOut).toHaveBeenCalled()

    delete (window as any).copilotApi
    wrapper.unmount()
  })
})
