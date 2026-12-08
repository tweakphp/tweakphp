<script setup lang="ts">
  import { computed } from 'vue'
  import type { Component } from 'vue'
  import {
    CheckCircleIcon,
    ExclamationCircleIcon,
    ExclamationTriangleIcon,
    InformationCircleIcon,
    XMarkIcon,
  } from '@heroicons/vue/24/outline'

  export type AlertVariant = 'info' | 'warning' | 'error' | 'success'

  interface VariantStyle {
    container: string
    icon: Component
    iconClass: string
    titleClass: string
    defaultRole: 'alert' | 'status'
  }

  const VARIANTS: Record<AlertVariant, VariantStyle> = {
    info: {
      container: 'border-sky-500/30 bg-sky-500/10',
      icon: InformationCircleIcon,
      iconClass: 'text-sky-400',
      titleClass: 'text-sky-400',
      defaultRole: 'status',
    },
    warning: {
      container: 'border-amber-500/30 bg-amber-500/10',
      icon: ExclamationTriangleIcon,
      iconClass: 'text-amber-500',
      titleClass: 'text-amber-500',
      defaultRole: 'status',
    },
    error: {
      container: 'border-red-500/30 bg-red-500/10',
      icon: ExclamationCircleIcon,
      iconClass: 'text-red-500',
      titleClass: 'text-red-400',
      defaultRole: 'alert',
    },
    success: {
      container: 'border-emerald-500/30 bg-emerald-500/10',
      icon: CheckCircleIcon,
      iconClass: 'text-emerald-500',
      titleClass: 'text-emerald-500',
      defaultRole: 'status',
    },
  }

  const props = withDefaults(
    defineProps<{
      variant?: AlertVariant
      title?: string
      dismissible?: boolean
      dismissLabel?: string
      role?: 'alert' | 'status' | 'note'
    }>(),
    {
      variant: 'info',
      title: '',
      dismissible: false,
      dismissLabel: 'Dismiss',
      role: undefined,
    }
  )

  const emit = defineEmits<{
    (e: 'dismiss'): void
  }>()

  const variantStyle = computed(() => VARIANTS[props.variant])
  const resolvedRole = computed(() => props.role ?? variantStyle.value.defaultRole)
</script>

<template>
  <div :role="resolvedRole" :class="['rounded-md border px-3 py-2.5 text-xs', variantStyle.container]">
    <div class="flex items-start gap-2.5">
      <component :is="variantStyle.icon" :class="['mt-0.5 size-4 shrink-0', variantStyle.iconClass]" />
      <div class="min-w-0 flex-1 space-y-1">
        <p v-if="title" :class="['font-medium', variantStyle.titleClass]">
          {{ title }}
        </p>
        <div v-if="$slots.default" class="leading-relaxed opacity-90 break-words">
          <slot />
        </div>
        <div v-if="$slots.actions" class="flex flex-wrap items-center gap-3 pt-0.5">
          <slot name="actions" />
        </div>
      </div>
      <button
        v-if="dismissible"
        type="button"
        :aria-label="dismissLabel"
        :class="[
          'shrink-0 rounded p-0.5 opacity-70 hover:opacity-100 transition cursor-pointer',
          variantStyle.iconClass,
        ]"
        @click="emit('dismiss')"
      >
        <XMarkIcon class="size-4" />
      </button>
    </div>
  </div>
</template>
