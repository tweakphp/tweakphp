// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { reactive, nextTick, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AiAutocompleteSetting from './AiAutocompleteSetting.vue'

const mockSettingsStore = reactive({
  settings: {
    aiStatus: false,
    aiProvider: null as string | null,
    aiModelId: null as string | null,
    aiApiKey: null as string | null,
    aiBaseUrl: null as string | null,
    aiProviderConfigs: {} as Record<
      string,
      { apiKey?: string | null; modelId?: string | null; baseUrl?: string | null }
    >,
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

const mockFetchModels = vi.fn()
const mockClearModels = vi.fn()
const mockError = ref<string | null>(null)
const mockLoading = ref(false)
const mockModels = ref<Array<{ id: string; name: string }>>([])

vi.mock('../../composables/useAiModels', () => ({
  useAiModels: () => ({
    models: mockModels,
    loading: mockLoading,
    error: mockError,
    fetchModels: mockFetchModels,
    clearModels: mockClearModels,
  }),
}))

describe('AiAutocompleteSetting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSettingsStore.settings.aiStatus = false
    mockSettingsStore.settings.aiProvider = null
    mockSettingsStore.settings.aiModelId = null
    mockSettingsStore.settings.aiApiKey = null
    mockSettingsStore.settings.aiBaseUrl = null
    mockSettingsStore.settings.aiProviderConfigs = {}
    mockError.value = null
    mockLoading.value = false
    mockModels.value = []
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
    expect(wrapper.find('#ai-provider option[value="openrouter"]').exists()).toBe(false)
    expect(wrapper.find('#ai-provider option[value="openai"]').exists()).toBe(true)
    expect(wrapper.find('#ai-provider option[value="anthropic"]').exists()).toBe(true)
    expect(wrapper.find('#ai-provider option[value="google"]').exists()).toBe(true)
    expect(wrapper.find('#ai-provider option[value="openai-compatible"]').exists()).toBe(true)
    expect(wrapper.find('#ai-provider option[value="copilot"]').exists()).toBe(true)
    expect(wrapper.find('#api-key').exists()).toBe(true)
    expect(wrapper.text()).toContain('Customization prompt')
    expect(wrapper.find('#ai-prompt-template-generate-code-from-comment').exists()).toBe(true)
    expect(wrapper.find('#ai-prompt-template-complete-comment').exists()).toBe(true)
    expect(wrapper.find('#ai-prompt-template-complete-code').exists()).toBe(true)

    wrapper.unmount()
  })

  it('shows base URL and fetches models for openai-compatible when baseUrl is set', async () => {
    mockSettingsStore.settings.aiStatus = true
    mockSettingsStore.settings.aiProvider = 'openai-compatible'
    mockSettingsStore.settings.aiBaseUrl = 'http://localhost:11434/v1'

    const wrapper = mount(AiAutocompleteSetting)
    await nextTick()

    expect(wrapper.find('#ai-base-url').exists()).toBe(true)
    expect(wrapper.find('#ai-model').exists()).toBe(true)
    expect(mockFetchModels).toHaveBeenCalledWith({
      provider: 'openai-compatible',
      apiKey: null,
      baseUrl: 'http://localhost:11434/v1',
    })

    wrapper.unmount()
  })

  it('renders Alert components for missing credentials and fetch errors', async () => {
    mockSettingsStore.settings.aiStatus = true
    mockSettingsStore.settings.aiProvider = 'openai'

    const wrapper = mount(AiAutocompleteSetting)
    await nextTick()

    const infoAlert = wrapper.find('[role="status"]')
    expect(infoAlert.exists()).toBe(true)
    expect(infoAlert.text()).toContain('Enter your API key above to fetch available models.')

    mockSettingsStore.settings.aiApiKey = 'bad-key'
    mockError.value = 'HTTP 401 (Unauthorized): Incorrect API key provided.'
    await nextTick()

    const errorAlert = wrapper.find('[role="alert"]')
    expect(errorAlert.exists()).toBe(true)
    expect(errorAlert.text()).toContain('Unable to fetch models')
    expect(errorAlert.text()).toContain('HTTP 401 (Unauthorized): Incorrect API key provided.')

    wrapper.unmount()
  })

  it('isolates credentials per provider and renders manual model fallback for openai-compatible', async () => {
    mockSettingsStore.settings.aiStatus = true
    mockSettingsStore.settings.aiProvider = 'google'
    mockSettingsStore.settings.aiApiKey = 'AIza-google'
    mockSettingsStore.settings.aiModelId = 'gemini-2.5-flash'
    mockSettingsStore.settings.aiProviderConfigs = {
      openai: { apiKey: 'sk-openai', modelId: 'gpt-4o-mini', baseUrl: null },
    }

    const wrapper = mount(AiAutocompleteSetting)
    await nextTick()

    const select = wrapper.find('#ai-provider')
    await select.setValue('openai')
    await select.trigger('change')
    await nextTick()

    expect(mockSettingsStore.settings.aiProviderConfigs.google).toEqual({
      apiKey: 'AIza-google',
      modelId: 'gemini-2.5-flash',
      baseUrl: null,
    })
    expect(mockSettingsStore.settings.aiApiKey).toBe('sk-openai')
    expect(mockSettingsStore.settings.aiModelId).toBe('gpt-4o-mini')
    expect(mockFetchModels).toHaveBeenLastCalledWith({
      provider: 'openai',
      apiKey: 'sk-openai',
      baseUrl: null,
    })

    await select.setValue('openai-compatible')
    await select.trigger('change')
    await nextTick()

    expect(mockSettingsStore.settings.aiApiKey).toBeNull()
    mockSettingsStore.settings.aiBaseUrl = 'http://localhost:11434/v1'
    mockError.value = 'HTTP 404 (Not Found)'
    await nextTick()

    expect(wrapper.find('#ai-model-manual').exists()).toBe(true)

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
