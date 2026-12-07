<script setup lang="ts">
  import { computed, ref } from 'vue'
  import Modal from '../Modal.vue'
  import { ModalSize } from '../../../types/modal.type'
  import DockerConnection from '../connections/DockerConnection.vue'
  import PrimaryButton from '../PrimaryButton.vue'
  import ArrowPathIcon from '../icons/ArrowPathIcon.vue'
  import { ConnectionConfig } from '../../../types/docker.type'

  const props = withDefaults(
    defineProps<{
      id?: number
      title?: string
      prefillFromCurrentTab?: boolean
    }>(),
    {
      id: undefined,
      title: '',
      prefillFromCurrentTab: true,
    }
  )

  const emit = defineEmits<{
    (e: 'connected', connection: ConnectionConfig): void
  }>()

  const modal = ref<InstanceType<typeof Modal> | null>(null)
  const form = ref<InstanceType<typeof DockerConnection> | null>(null)

  const modalTitle = computed(() => props.title || (props.id ? 'Edit Connection' : 'Connect to Docker'))

  const openModal = () => {
    modal.value?.openModal()
  }

  const closeModal = () => {
    modal.value?.closeModal()
  }

  const onConnected = (connection: ConnectionConfig) => {
    closeModal()
    emit('connected', connection)
  }

  defineExpose({ openModal, closeModal })
</script>

<template>
  <Modal ref="modal" :title="modalTitle" :size="ModalSize.TWO_XL">
    <DockerConnection
      ref="form"
      :id="props.id"
      :prefill-from-current-tab="props.prefillFromCurrentTab"
      @connected="onConnected"
    />
    <template #actions>
      <div class="flex justify-end gap-2">
        <PrimaryButton @click="form?.connect()" :disabled="form?.connecting">
          <ArrowPathIcon
            v-if="form?.connecting"
            :spin="true"
            class="w-4 h-4 cursor-pointer hover:text-primary-500 animate-spin mr-1"
          />
          Connect
        </PrimaryButton>
      </div>
    </template>
  </Modal>
</template>
