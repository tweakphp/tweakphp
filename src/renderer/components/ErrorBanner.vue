<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { ChevronDownIcon } from '@heroicons/vue/24/outline'
  import Alert from './Alert.vue'
  import { formatConnectionError } from '../utils/connection-error'

  const props = withDefaults(
    defineProps<{
      error: unknown
      title?: string
      dismissible?: boolean
    }>(),
    {
      title: '',
      dismissible: false,
    }
  )

  const emit = defineEmits<{
    (e: 'dismiss'): void
  }>()

  const showDetails = ref(false)
  const formatted = computed(() => formatConnectionError(props.error))

  watch(
    () => props.error,
    () => {
      showDetails.value = false
    }
  )
</script>

<template>
  <Alert
    v-if="formatted.message"
    variant="error"
    :title="title"
    :dismissible="dismissible"
    dismiss-label="Dismiss error"
    @dismiss="emit('dismiss')"
  >
    <p>{{ formatted.message }}</p>
    <template v-if="formatted.details || $slots.actions" #actions>
      <button
        v-if="formatted.details"
        type="button"
        class="inline-flex items-center gap-1 text-[11px] font-medium text-red-400 hover:text-red-300 cursor-pointer transition"
        :aria-expanded="showDetails"
        @click="showDetails = !showDetails"
      >
        <span>{{ showDetails ? 'Hide details' : 'Show details' }}</span>
        <ChevronDownIcon class="size-3 transition-transform duration-150" :class="{ 'rotate-180': showDetails }" />
      </button>
      <slot name="actions" />
    </template>
    <pre
      v-if="showDetails && formatted.details"
      class="mt-2 max-h-28 overflow-y-auto rounded border border-red-500/20 bg-black/5 dark:bg-black/30 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words select-text"
      >{{ formatted.details }}</pre>
  </Alert>
</template>
