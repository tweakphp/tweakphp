<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { ArrowPathIcon, CommandLineIcon } from '@heroicons/vue/24/outline'
  import Alert from '../Alert.vue'
  import Modal from '../Modal.vue'
  import { ModalSize } from '../../../types/modal.type'
  import TextInput from '../TextInput.vue'
  import PrimaryButton from '../PrimaryButton.vue'
  import SecondaryButton from '../SecondaryButton.vue'
  import DetectedPhpList from '../DetectedPhpList.vue'
  import events from '../../events'
  import router from '../../router'
  import { useSettingsStore } from '../../stores/settings'

  type PhpRequiredReason = 'missing' | 'wsl-php-invalid'

  interface PhpRequiredDetail {
    tabId?: number
    reason?: PhpRequiredReason
    distro?: string
    details?: string
  }

  const settingsStore = useSettingsStore()

  const modal = ref<InstanceType<typeof Modal> | null>(null)
  const phpPath = ref('')
  const detecting = ref(false)
  const hasScanned = ref(false)
  const detectedPaths = ref<string[]>([])
  const validationError = ref('')
  const returnTabId = ref<number | null>(null)
  const reason = ref<PhpRequiredReason>('missing')
  const wslDistro = ref('')
  const errorDetails = ref('')

  const trimmedPhpPath = computed(() => phpPath.value.trim())
  const isWslInvalid = computed(() => reason.value === 'wsl-php-invalid')
  const modalTitle = computed(() => {
    if (!isWslInvalid.value) return 'PHP path is not set'
    return wslDistro.value ? `PHP not found in WSL (${wslDistro.value})` : 'PHP not found in WSL'
  })
  const modalSubtitle = computed(() =>
    isWslInvalid.value ? 'WSL local execution configuration' : 'Local PHP configuration required'
  )
  const wslExamplePath = computed(() => `\\\\wsl.localhost\\${wslDistro.value || 'Ubuntu'}\\usr\\bin\\php`)

  let detectRequest = 0

  const clearDetectListener = () => {
    detectRequest++
  }

  const phpLocatedListener = (locatedPath: string) => {
    if (modal.value?.isModalOpen && typeof locatedPath === 'string' && locatedPath) {
      phpPath.value = locatedPath
    }
  }

  const phpRequiredListener = (event: Event) => {
    const detail = (event as CustomEvent<PhpRequiredDetail | undefined>).detail
    if (typeof detail?.tabId === 'number') {
      returnTabId.value = detail.tabId
    } else if (!modal.value?.isModalOpen) {
      returnTabId.value = null
    }

    if (modal.value?.isModalOpen) {
      return
    }

    reason.value = detail?.reason === 'wsl-php-invalid' ? 'wsl-php-invalid' : 'missing'
    wslDistro.value = detail?.distro?.trim() ?? ''
    errorDetails.value = detail?.details?.trim() ?? ''
    phpPath.value = settingsStore.settings.php ?? ''
    detectedPaths.value = []
    hasScanned.value = false
    validationError.value = ''
    detecting.value = false
    modal.value?.openModal()
  }

  const detectPhp = async () => {
    if (detecting.value) {
      return
    }

    clearDetectListener()
    detecting.value = true
    hasScanned.value = false
    validationError.value = ''

    const request = detectRequest
    try {
      const paths = await window.ipcRenderer.invoke('settings.detect-php')
      if (request !== detectRequest) return
      detecting.value = false
      hasScanned.value = true
      detectedPaths.value = Array.isArray(paths) ? paths : []
      if (detectedPaths.value.length > 0 && !phpPath.value.trim()) {
        phpPath.value = detectedPaths.value[0]
      }
    } catch {
      if (request !== detectRequest) return
      detecting.value = false
      hasScanned.value = true
      detectedPaths.value = []
    }
  }

  const selectDetectedPhp = (path: string) => {
    phpPath.value = path
    validationError.value = ''
  }

  const savePhpPath = async () => {
    const nextPath = trimmedPhpPath.value
    if (!nextPath) {
      validationError.value = 'Please enter a PHP executable path or detect one.'
      return
    }

    validationError.value = ''
    settingsStore.settings.php = nextPath
    settingsStore.update()

    const tabId = returnTabId.value
    returnTabId.value = null
    clearDetectListener()
    detecting.value = false
    modal.value?.closeModal()

    if (tabId !== null && router.currentRoute.value.name === 'settings') {
      await router.replace({ name: 'code', params: { id: tabId } })
    }
  }

  const goToSettings = async () => {
    returnTabId.value = null
    clearDetectListener()
    detecting.value = false
    modal.value?.closeModal()

    if (router.currentRoute.value.name !== 'settings') {
      await router.push({ name: 'settings', query: { missingPhp: '1' } })
    }
    events.dispatchEvent(new CustomEvent('settings.focus-php'))
  }

  const cancel = () => {
    modal.value?.closeModal()
    onClosed()
  }

  const onClosed = () => {
    clearDetectListener()
    detecting.value = false
    returnTabId.value = null
    reason.value = 'missing'
    wslDistro.value = ''
    errorDetails.value = ''
  }

  onMounted(() => {
    events.addEventListener('settings.php-required', phpRequiredListener)
    window.ipcRenderer.on('settings.php-located', phpLocatedListener)
  })

  onBeforeUnmount(() => {
    events.removeEventListener('settings.php-required', phpRequiredListener)
    window.ipcRenderer.removeListener('settings.php-located', phpLocatedListener)
    clearDetectListener()
  })
</script>

<template>
  <Modal ref="modal" :size="ModalSize.LG" @closed="onClosed">
    <template #title>
      <div class="flex items-center gap-3">
        <div
          class="flex size-9 shrink-0 items-center justify-center rounded-lg border"
          :style="{
            backgroundColor: settingsStore.colors.backgroundLight,
            borderColor: settingsStore.colors.border,
          }"
        >
          <CommandLineIcon class="size-5 text-primary-500" />
        </div>
        <div>
          <div>{{ modalTitle }}</div>
          <p class="text-xs font-normal opacity-60">{{ modalSubtitle }}</p>
        </div>
      </div>
    </template>

    <div class="space-y-4">
      <Alert v-if="isWslInvalid" variant="error" title="Could not run PHP inside WSL">
        <p>
          This project runs inside WSL<template v-if="wslDistro"> ({{ wslDistro }})</template>, but TweakPHP could not
          start PHP<template v-if="settingsStore.settings.php">
            using <code>{{ settingsStore.settings.php }}</code></template
          >.
        </p>
        <ul class="mt-1.5 list-disc space-y-1 pl-4">
          <li>
            Click <strong>Detect PHP</strong> and select a WSL PHP binary, or enter a path like
            <code>{{ wslExamplePath }}</code
            >.
          </li>
          <li>
            If PHP is not installed in {{ wslDistro || 'this WSL distro' }} yet, install it inside WSL (e.g.
            <code>sudo apt install php-cli</code>).
          </li>
          <li>
            If this project runs in a container or remote environment, switch to <strong>Docker</strong>,
            <strong>SSH</strong>, or <strong>Kubernetes</strong> in the toolbar.
          </li>
        </ul>
        <pre
          v-if="errorDetails"
          class="mt-2 max-h-24 overflow-y-auto rounded border border-red-500/20 bg-black/5 dark:bg-black/30 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words select-text"
          >{{ errorDetails }}</pre>
      </Alert>
      <Alert v-else variant="warning">
        TweakPHP needs the path to your local PHP executable to run and inspect local projects. Enter it below or scan
        common system locations.
      </Alert>

      <div class="space-y-1.5">
        <label for="php-path-modal-input" class="block text-xs font-medium opacity-80">PHP executable path</label>
        <div class="flex items-center gap-2">
          <TextInput
            id="php-path-modal-input"
            v-model="phpPath"
            :placeholder="isWslInvalid ? wslExamplePath : 'e.g. C:\\php\\php.exe or /usr/bin/php'"
            aria-label="PHP executable path"
            class="flex-1 h-8 font-mono text-xs"
            autofocus
            @input="validationError = ''"
            @keydown.enter.prevent="savePhpPath"
          />
          <SecondaryButton :disabled="detecting" class="whitespace-nowrap select-none" @click="detectPhp">
            <ArrowPathIcon class="mr-1.5 size-4" :class="{ 'animate-spin': detecting }" />
            {{ detecting ? 'Scanning...' : 'Detect PHP' }}
          </SecondaryButton>
        </div>
        <Alert v-if="validationError" variant="error">{{ validationError }}</Alert>
      </div>

      <DetectedPhpList
        v-if="detectedPaths.length > 0"
        :paths="detectedPaths"
        :selected-path="phpPath"
        @select="selectDetectedPhp"
      />

      <p v-else-if="hasScanned && !detecting" class="text-xs opacity-60">
        No PHP binaries found in common locations. Enter the path manually above or open Settings.
      </p>
    </div>

    <template #actions>
      <div class="flex items-center justify-between gap-2 pt-1">
        <SecondaryButton without-border class="!px-2 text-xs opacity-80 hover:opacity-100" @click="goToSettings">
          Open Settings
        </SecondaryButton>
        <div class="flex items-center gap-2">
          <SecondaryButton @click="cancel">Cancel</SecondaryButton>
          <PrimaryButton :disabled="!trimmedPhpPath" @click="savePhpPath">Save &amp; Continue</PrimaryButton>
        </div>
      </div>
    </template>
  </Modal>
</template>
