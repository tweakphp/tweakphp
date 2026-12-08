<script setup lang="ts">
  import Title from '../../components/Title.vue'
  import Divider from '../../components/Divider.vue'
  import { useSettingsStore } from '../../stores/settings'
  import SelectInput from '../../components/SelectInput.vue'
  import TextInput from '../../components/TextInput.vue'
  import { useAiModels } from '../../composables/useAiModels'
  import { ref, onMounted, onBeforeUnmount, computed } from 'vue'
  import type { AiSdkProviderId } from '../../../types/ai/provider.type'
  import type { CopilotStatus } from '../../../types/copilot.type'
  import SwitchInput from '@/components/SwitchInput.vue'
  import TextareaInput from '@/components/TextareaInput.vue'
  import {
    DEFAULT_PROMPT_COMPLETE_CODE,
    DEFAULT_PROMPT_COMPLETE_COMMENT,
    DEFAULT_PROMPT_GENERATE_CODE_FROM_COMMENT,
  } from '../../../types/ai/prompts.ts'
  import PrimaryButton from '@/components/PrimaryButton.vue'
  import ArrowPathIcon from '@/components/icons/ArrowPathIcon.vue'
  import Alert from '@/components/Alert.vue'
  import ToastAlert from '@/components/ToastAlert.vue'
  import FormField from '@/components/forms/FormField.vue'

  const saved = ref(false)
  const showToast = ref(false)
  const settingsStore = useSettingsStore()

  const aiProvider = computed({
    get: () => settingsStore.settings.aiProvider ?? '',
    set: (value: string) => {
      settingsStore.settings.aiProvider = value || null
    },
  })

  const aiModelId = computed({
    get: () => settingsStore.settings.aiModelId ?? '',
    set: (value: string) => {
      settingsStore.settings.aiModelId = value || null
    },
  })

  const aiApiKey = computed({
    get: () => settingsStore.settings.aiApiKey ?? '',
    set: (value: string) => {
      settingsStore.settings.aiApiKey = value || null
    },
  })

  const aiBaseUrl = computed({
    get: () => settingsStore.settings.aiBaseUrl ?? '',
    set: (value: string) => {
      settingsStore.settings.aiBaseUrl = value || null
    },
  })

  const AI_SDK_PROVIDERS: AiSdkProviderId[] = ['openai', 'anthropic', 'google', 'openai-compatible']

  const isAiSdkProviderId = (value: unknown): value is AiSdkProviderId =>
    typeof value === 'string' && AI_SDK_PROVIDERS.includes(value as AiSdkProviderId)

  const { models, loading, error, fetchModels, clearModels } = useAiModels()

  const lastProvider = ref<string | null>(settingsStore.settings.aiProvider ?? null)

  const copilotStatus = ref<CopilotStatus>({
    signedIn: false,
    user: null,
    kind: 'Inactive',
    busy: false,
    message: null,
  })
  const copilotLoadingStatus = ref(false)
  const copilotSigningIn = ref(false)
  const copilotUserCode = ref<string | null>(null)
  const copilotVerificationUri = ref<string | null>(null)
  const copilotError = ref<string | null>(null)
  let unsubscribeSignInCode: (() => void) | null = null
  let unsubscribeStatusChanged: (() => void) | null = null

  const isCopilotProvider = computed(() => settingsStore.settings.aiProvider === 'copilot')
  const isAiSdkProviderSelected = computed(() => isAiSdkProviderId(settingsStore.settings.aiProvider))
  const isOpenAiCompatible = computed(() => settingsStore.settings.aiProvider === 'openai-compatible')
  const canFetchModels = computed(() => {
    if (!isAiSdkProviderSelected.value) return false
    if (isOpenAiCompatible.value) {
      return Boolean((settingsStore.settings.aiBaseUrl ?? '').trim())
    }
    return Boolean((settingsStore.settings.aiApiKey ?? '').trim())
  })
  const showManualModelInput = computed(
    () =>
      isOpenAiCompatible.value && canFetchModels.value && !loading.value && (!!error.value || models.value.length === 0)
  )

  const syncProviderConfig = (provider: AiSdkProviderId) => {
    settingsStore.settings.aiProviderConfigs = {
      ...(settingsStore.settings.aiProviderConfigs ?? {}),
      [provider]: {
        apiKey: settingsStore.settings.aiApiKey ?? null,
        modelId: settingsStore.settings.aiModelId ?? null,
        baseUrl: settingsStore.settings.aiBaseUrl ?? null,
      },
    }
  }

  const refreshModels = async () => {
    if (!canFetchModels.value) {
      clearModels()
      return
    }
    await fetchModels({
      provider: settingsStore.settings.aiProvider as AiSdkProviderId,
      apiKey: settingsStore.settings.aiApiKey,
      baseUrl: settingsStore.settings.aiBaseUrl,
    })
  }

  const refreshCopilotStatus = async () => {
    if (!window.copilotApi) return
    copilotLoadingStatus.value = true
    try {
      copilotStatus.value = await window.copilotApi.status()
    } finally {
      copilotLoadingStatus.value = false
    }
  }

  const copilotSignIn = async () => {
    if (!window.copilotApi) return
    copilotSigningIn.value = true
    copilotError.value = null
    copilotUserCode.value = null
    try {
      const result = await window.copilotApi.signIn()
      if (result.success) {
        copilotUserCode.value = null
        await refreshCopilotStatus()
      } else {
        copilotError.value = result.error
      }
    } catch (err: any) {
      copilotError.value = err?.message || 'GitHub Copilot sign-in failed.'
    } finally {
      copilotSigningIn.value = false
    }
  }

  const copilotSignOut = async () => {
    if (!window.copilotApi) return
    await window.copilotApi.signOut()
    await refreshCopilotStatus()
  }

  onMounted(() => {
    if (isAiSdkProviderSelected.value) {
      refreshModels()
    }

    if (settingsStore.settings.aiProvider === 'copilot') {
      refreshCopilotStatus()
    }

    unsubscribeSignInCode =
      window.copilotApi?.onSignInCode(data => {
        copilotUserCode.value = data.userCode
        copilotVerificationUri.value = data.verificationUri
      }) ?? null

    unsubscribeStatusChanged =
      window.copilotApi?.onStatusChanged(status => {
        copilotStatus.value = status
      }) ?? null

    if (!settingsStore.settings.aiPromptTemplateGenerateCodeFromComment) {
      settingsStore.settings.aiPromptTemplateGenerateCodeFromComment = DEFAULT_PROMPT_GENERATE_CODE_FROM_COMMENT
    }

    if (!settingsStore.settings.aiPromptTemplateCompleteComment) {
      settingsStore.settings.aiPromptTemplateCompleteComment = DEFAULT_PROMPT_COMPLETE_COMMENT
    }

    if (!settingsStore.settings.aiPromptTemplateCompleteCode) {
      settingsStore.settings.aiPromptTemplateCompleteCode = DEFAULT_PROMPT_COMPLETE_CODE
    }
  })

  onBeforeUnmount(() => {
    unsubscribeSignInCode?.()
    unsubscribeStatusChanged?.()
  })

  const onProviderChange = () => {
    const previous = lastProvider.value
    const next = settingsStore.settings.aiProvider ?? null

    if (previous !== next && isAiSdkProviderId(previous)) {
      syncProviderConfig(previous)
    }
    lastProvider.value = next

    if (next === 'copilot') {
      copilotError.value = null
      clearModels()
      refreshCopilotStatus()
    } else if (isAiSdkProviderId(next)) {
      const savedConfig = settingsStore.settings.aiProviderConfigs?.[next]
      settingsStore.settings.aiApiKey = savedConfig?.apiKey ?? null
      settingsStore.settings.aiModelId = savedConfig?.modelId ?? null
      settingsStore.settings.aiBaseUrl = savedConfig?.baseUrl ?? null
      window.copilotApi?.stop?.()
      refreshModels()
    } else {
      clearModels()
      window.copilotApi?.stop?.()
    }

    saveSettings()
  }

  const onCredentialsChange = () => {
    saveSettings()
    refreshModels()
  }

  const onToggleAiStatus = (enabled: boolean) => {
    if (!enabled) {
      window.copilotApi?.stop?.()
      clearModels()
    } else if (settingsStore.settings.aiProvider === 'copilot') {
      refreshCopilotStatus()
    } else if (isAiSdkProviderSelected.value) {
      refreshModels()
    }
    saveSettings()
  }

  const saveSettings = () => {
    if (isAiSdkProviderId(settingsStore.settings.aiProvider)) {
      syncProviderConfig(settingsStore.settings.aiProvider)
    }
    saved.value = true
    showToast.value = true
    settingsStore.update()
    setTimeout(() => {
      saved.value = false
      showToast.value = false
    }, 2000)
  }

  function resetAiPromptTemplateCompleteComment() {
    settingsStore.settings.aiPromptTemplateCompleteComment = DEFAULT_PROMPT_COMPLETE_COMMENT
    saveSettings()
  }

  function resetAiPromptTemplateGenerateCodeFromComment() {
    settingsStore.settings.aiPromptTemplateGenerateCodeFromComment = DEFAULT_PROMPT_GENERATE_CODE_FROM_COMMENT
    saveSettings()
  }

  function resetAiPromptTemplateCompleteCode() {
    settingsStore.settings.aiPromptTemplateCompleteCode = DEFAULT_PROMPT_COMPLETE_CODE
    saveSettings()
  }
</script>

<template>
  <div>
    <ToastAlert v-if="showToast" title="Settings Saved" />
    <div class="flex items-center justify-between overscroll-y-contain">
      <Title>AI Completion</Title>
    </div>
    <p class="mt-2 text-xs opacity-70">Configure the AI provider, model, API key, and prompt templates.</p>
    <Divider class="mt-3" />

    <FormField
      class="mt-3"
      label="Active"
      align="start"
      description="Enable AI-powered code completion and generation in the editor."
      :divider="settingsStore.settings.aiStatus"
    >
      <SwitchInput
        id="ai-status"
        v-model="settingsStore.settings.aiStatus"
        @update:model-value="onToggleAiStatus($event)"
      >
      </SwitchInput>
    </FormField>

    <template v-if="settingsStore.settings.aiStatus">
      <FormField
        class="mt-3"
        label="Provider"
        align="start"
        description="The AI service used for completion and code generation requests."
      >
        <SelectInput
          id="ai-provider"
          v-model="aiProvider"
          @change="onProviderChange()"
          placeholder="Select the AI provider"
        >
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic</option>
          <option value="google">Google Gemini</option>
          <option value="openai-compatible">OpenAI Compatible (Ollama, LM Studio, Custom)</option>
          <option value="copilot">GitHub Copilot</option>
        </SelectInput>
      </FormField>
      <template v-if="isCopilotProvider">
        <Divider class="mt-3" />
        <FormField class="mt-3" label="Status">
          <div class="text-sm">
            <span v-if="copilotLoadingStatus" class="opacity-70">Checking...</span>
            <span v-else-if="copilotStatus.signedIn" class="text-green-500">
              Signed in<template v-if="copilotStatus.user"> as {{ copilotStatus.user }}</template>
            </span>
            <span v-else class="opacity-70">Not signed in</span>
          </div>
        </FormField>
        <p
          v-if="copilotStatus.message && (copilotStatus.kind === 'Error' || copilotStatus.kind === 'Warning')"
          class="text-xs text-red-500 mt-1"
        >
          {{ copilotStatus.message }}
        </p>
        <div v-if="!copilotStatus.signedIn" class="mt-3">
          <p class="text-xs opacity-70">
            Sign in with your GitHub account via the official GitHub Copilot Language Server. A GitHub Copilot plan
            (Free, Pro, Business, or Enterprise) is required.
          </p>
          <div v-if="copilotSigningIn && copilotUserCode" class="mt-3 border rounded-md p-4 text-center">
            <p class="text-xs opacity-70">Waiting for authorization. Enter this code on GitHub:</p>
            <p class="mt-2 text-2xl font-mono font-bold tracking-widest select-all">{{ copilotUserCode }}</p>
            <p class="mt-2 text-xs opacity-70">
              The browser opened {{ copilotVerificationUri }}. If it did not, open it manually and enter the code.
            </p>
          </div>
          <div class="flex items-center gap-3 py-3">
            <PrimaryButton @click="copilotSignIn()" :disabled="copilotSigningIn">
              <ArrowPathIcon v-if="copilotSigningIn" :spin="true" class="w-4 h-4 animate-spin mr-1" />
              {{ copilotSigningIn ? 'Waiting for GitHub...' : 'Sign in with GitHub' }}
            </PrimaryButton>
          </div>
          <p v-if="copilotError" class="text-xs text-red-500 mt-1">{{ copilotError }}</p>
        </div>
        <div v-else class="flex items-center gap-3 py-3">
          <PrimaryButton @click="copilotSignOut()">Sign out</PrimaryButton>
        </div>
      </template>
      <template v-if="!isCopilotProvider">
        <template v-if="isOpenAiCompatible">
          <Divider class="mt-3" />
          <FormField
            class="mt-3"
            label="Base URL"
            align="start"
            description="OpenAI-compatible endpoint URL (e.g. Ollama or LM Studio)."
          >
            <TextInput
              id="ai-base-url"
              type="text"
              class="w-full"
              v-model="aiBaseUrl"
              @change="onCredentialsChange()"
              placeholder="http://localhost:11434/v1"
            />
          </FormField>
        </template>

        <Divider class="mt-3" />
        <FormField
          class="mt-3"
          label="API Key"
          align="start"
          description="Authentication key issued by the selected provider."
          divider
        >
          <TextInput
            id="api-key"
            type="password"
            class="w-full"
            v-model="aiApiKey"
            @change="onCredentialsChange()"
            :placeholder="
              isOpenAiCompatible ? 'Optional API key (leave empty for local servers)' : 'Insert your API key here'
            "
          />
        </FormField>

        <p class="text-xs opacity-70 mt-3">
          Your API key is stored locally and only used to send requests to the selected provider.
        </p>

        <template v-if="isAiSdkProviderSelected">
          <Divider class="mt-3" />
          <FormField
            class="mt-3"
            label="Models"
            align="start"
            description="Models fetched dynamically from the selected provider."
          >
            <div class="flex items-center gap-2">
              <SelectInput
                id="ai-model"
                class="flex-1"
                v-model="aiModelId"
                @change="saveSettings()"
                placeholder="Select the AI Model"
                :disabled="loading || !canFetchModels || models.length === 0"
              >
                <option v-if="loading" value="" disabled>Loading models...</option>
                <option v-for="model in models" :key="model.id" :value="model.id">
                  {{ model.name }}
                </option>
              </SelectInput>
              <PrimaryButton
                id="refresh-ai-models"
                type="button"
                @click="refreshModels()"
                :disabled="loading || !canFetchModels"
                title="Refresh models"
              >
                <ArrowPathIcon class="w-4 h-4" :class="{ 'animate-spin': loading }" />
              </PrimaryButton>
            </div>
          </FormField>
          <Alert v-if="!canFetchModels" variant="info" class="mt-3">
            {{
              isOpenAiCompatible
                ? 'Enter a Base URL above to fetch available models.'
                : 'Enter your API key above to fetch available models.'
            }}
          </Alert>
          <Alert v-else-if="error" variant="error" title="Unable to fetch models" class="mt-3">
            {{ error }}
          </Alert>
          <FormField
            v-if="showManualModelInput"
            class="mt-3"
            label="Custom Model ID"
            align="start"
            description="Fallback model identifier if the endpoint does not expose /models."
          >
            <TextInput
              id="ai-model-manual"
              type="text"
              class="w-full"
              v-model="aiModelId"
              @change="saveSettings()"
              placeholder="e.g. qwen2.5-coder:7b"
            />
          </FormField>
          <p class="text-xs opacity-70 mt-3">
            Fast, lightweight models (such as gpt-4o-mini, claude-3-5-haiku, or gemini-2.5-flash) are recommended for
            responsive inline autocompletion.
          </p>
        </template>

        <Title class="mt-12">Customization prompt</Title>
        <Divider class="mt-3" />

        <div class="mt-3 grid grid-cols-1 items-start">
          <div class="pt-2">Generate code from comment prompt template</div>
          <p class="text-xs opacity-70 my-3">
            This template is used when requesting the model to generate code starting from a comment. You can use it to
            have the model create functions or classes based on specifications described in comments.
          </p>
          <TextareaInput
            id="ai-prompt-template-generate-code-from-comment"
            v-model="settingsStore.settings.aiPromptTemplateGenerateCodeFromComment"
            :rows="8"
          />
          <div class="flex items-center gap-3 py-3">
            <PrimaryButton @click="saveSettings()">Save</PrimaryButton>
            <PrimaryButton @click="resetAiPromptTemplateGenerateCodeFromComment()">Reset</PrimaryButton>
          </div>
        </div>

        <Divider class="mt-3" />

        <div class="mt-3 grid grid-cols-1 items-start">
          <div class="pt-2">Complete comment prompt template</div>
          <p class="text-xs opacity-70 my-3">
            This template is used when requesting the model to complete an existing comment. You can use it to have the
            model suggest more detailed descriptions or additional explanations.
          </p>
          <TextareaInput
            id="ai-prompt-template-complete-comment"
            v-model="settingsStore.settings.aiPromptTemplateCompleteComment"
            :rows="8"
          />
          <div class="flex items-center gap-3 py-3">
            <PrimaryButton @click="saveSettings()">Save</PrimaryButton>
            <PrimaryButton @click="resetAiPromptTemplateCompleteComment()">Reset</PrimaryButton>
          </div>
        </div>

        <Divider class="mt-3" />

        <div class="mt-3 grid grid-cols-1 items-start">
          <div class="pt-2">Complete code prompt template</div>
          <p class="text-xs opacity-70 my-3">
            This template is used when requesting the model to complete an existing code block. You can use it to have
            the model suggest completions for functions or classes.
          </p>
          <TextareaInput
            id="ai-prompt-template-complete-code"
            v-model="settingsStore.settings.aiPromptTemplateCompleteCode"
            :rows="8"
          />
          <div class="flex items-center gap-3 py-3">
            <PrimaryButton @click="saveSettings()">Save</PrimaryButton>
            <PrimaryButton @click="resetAiPromptTemplateCompleteCode()">Reset</PrimaryButton>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>
