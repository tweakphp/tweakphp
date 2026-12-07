<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { ChevronDownIcon, ExclamationCircleIcon, XMarkIcon } from '@heroicons/vue/24/outline'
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
  <div
    v-if="formatted.message"
    role="alert"
    class="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs"
  >
    <div class="flex items-start gap-2.5">
      <ExclamationCircleIcon class="mt-0.5 size-4 shrink-0 text-red-500" />
      <div class="min-w-0 flex-1 space-y-1.5">
        <p v-if="title" class="font-medium text-red-600 dark:text-red-300">
          {{ title }}
        </p>
        <p class="leading-relaxed text-red-600 dark:text-red-300 break-words">
          {{ formatted.message }}
        </p>
        <div v-if="formatted.details || $slots.actions" class="flex flex-wrap items-center gap-3 pt-0.5">
          <button
            v-if="formatted.details"
            type="button"
            class="inline-flex items-center gap-1 text-[11px] font-medium text-red-600/80 dark:text-red-300/80 hover:text-red-600 dark:hover:text-red-200 cursor-pointer transition"
            :aria-expanded="showDetails"
            @click="showDetails = !showDetails"
          >
            <span>{{ showDetails ? 'Hide details' : 'Show details' }}</span>
            <ChevronDownIcon class="size-3 transition-transform duration-150" :class="{ 'rotate-180': showDetails }" />
          </button>
          <slot name="actions" />
        </div>
        <pre
          v-if="showDetails && formatted.details"
          class="max-h-28 overflow-y-auto rounded border border-red-500/20 bg-black/5 dark:bg-black/30 p-2 font-mono text-[11px] leading-relaxed text-red-700 dark:text-red-200/90 whitespace-pre-wrap break-words select-text"
          >{{ formatted.details }}</pre>
      </div>
      <button
        v-if="dismissible"
        type="button"
        aria-label="Dismiss error"
        class="shrink-0 rounded p-0.5 text-red-500/70 hover:text-red-500 transition cursor-pointer"
        @click="emit('dismiss')"
      >
        <XMarkIcon class="size-4" />
      </button>
    </div>
  </div>
</template>
