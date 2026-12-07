<script setup lang="ts">
  import { useSettingsStore } from '../../stores/settings'
  import { useTabsStore, isRemoteOnly } from '../../stores/tabs'
  import { useFoldersStore } from '../../stores/folders'
  import { useHistoryStore } from '../../stores/history'
  import {
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuPortal,
    ContextMenuRoot,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
  } from 'reka-ui'
  import { computed, ref } from 'vue'
  import RenameTabModal from '@/components/modals/RenameTabModal.vue'
  const changeNameProject = ref()
  import { Tab } from '../../../types/tab.type'
  import { WorkspaceFolder } from '../../../types/workspace-folder.type'
  import PencilIcon from '@/components/icons/PencilIcon.vue'
  import events from '../../events'
  import {
    ArchiveBoxIcon,
    ArrowTopRightOnSquareIcon,
    CheckIcon,
    DocumentDuplicateIcon,
    FolderIcon,
    FolderOpenIcon,
    FolderPlusIcon,
    StarIcon,
    SwatchIcon,
    TagIcon,
  } from '@heroicons/vue/24/outline'
  import NewFolderModal from '@/components/modals/NewFolderModal.vue'
  import PromptModal from '@/components/modals/PromptModal.vue'
  import ChangePathModal from '@/components/modals/ChangePathModal.vue'

  const settingsStore = useSettingsStore()
  const tabsStore = useTabsStore()
  const foldersStore = useFoldersStore()
  const historyStore = useHistoryStore()

  const COLORS = [
    'slate',
    'gray',
    'red',
    'orange',
    'amber',
    'yellow',
    'lime',
    'green',
    'emerald',
    'teal',
    'cyan',
    'sky',
    'blue',
    'indigo',
    'violet',
    'purple',
    'fuchsia',
    'pink',
    'rose',
  ]

  const LEVELS = ['local', 'testing', 'development', 'staging', 'production', 'alpha', 'beta']

  const props = defineProps<{
    tab: Tab
  }>()

  const lastFolderName = computed(() => {
    const pathParts = (props.tab.path ?? '').split(/[/\\]/)
    return pathParts[pathParts.length - 1] || null
  })

  const openingModal = ref(false)

  function onContextMenuOpenChange(open: boolean) {
    if (open) openingModal.value = false
  }

  function onContextCloseAutoFocus(event: Event) {
    if (openingModal.value) {
      event.preventDefault()
      openingModal.value = false
    }
  }

  function openModalChangeName() {
    openingModal.value = true
    changeNameProject.value.openModal()
  }

  const changePathProject = ref()

  function openModalChangePath() {
    if (isRemoteOnly(props.tab)) {
      return
    }
    changePathProject.value?.openModal()
  }

  function changePath(path: string) {
    if (isRemoteOnly(props.tab)) {
      return
    }
    tabsStore.updateTabPath(props.tab.id, path)
    historyStore.addHistory({ path })
  }

  function goToFolder() {
    if (isRemoteOnly(props.tab)) {
      return
    }
    window.ipcRenderer.send('source.openPath', props.tab.path)
  }

  function archiveTab() {
    openingModal.value = true
    events.dispatchEvent(new CustomEvent('tab.archive.request', { detail: props.tab.id }))
  }

  function togglePin() {
    tabsStore.togglePin(props.tab.id)
  }

  function duplicateTab() {
    tabsStore.duplicateTab(props.tab.id)
  }

  function setColor(color: string | null) {
    tabsStore.updateTabColor(props.tab.id, color)
  }

  function setTag(tag: string | null) {
    tabsStore.updateTabTag(props.tab.id, tag)
  }

  const customTagModal = ref()

  function openCustomTagModal() {
    openingModal.value = true
    customTagModal.value?.openModal()
  }

  function moveToFolder(folderId: number | null) {
    tabsStore.moveTab(props.tab.id, folderId, 0)
  }

  const newFolderModal = ref()

  function openNewFolderModal() {
    openingModal.value = true
    newFolderModal.value?.openModal()
  }

  function onFolderCreated(folder: WorkspaceFolder) {
    tabsStore.moveTab(props.tab.id, folder.id, 0)
    // the new folder is created collapsed, like every other new folder
    foldersStore.collapseFolder(folder.id)
  }

  const hoverChangeName = ref(false)
  const hoverChangePath = ref(false)
  const hoverGoToFolder = ref(false)
  const hoverArchiveTab = ref(false)
  const hoverPin = ref(false)
  const hoverNoFolder = ref(false)
  const hoverDuplicate = ref(false)
  const hoverNewFolder = ref(false)
</script>

<template>
  <ContextMenuRoot @update:open="onContextMenuOpenChange">
    <ContextMenuTrigger as-child>
      <slot />
    </ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent
        class="text-sm p-1 w-[200px] -ml-1 z-50 outline focus:!outline-primary-500 rounded-md grid grid-cols-1 gap-1 border shadow-lg"
        :style="{
          backgroundColor: settingsStore.colors.backgroundLight,
          color: settingsStore.colors.foreground,
          outlineColor: settingsStore.colors.border,
          borderColor: settingsStore.colors.border,
        }"
        :side-offset="5"
        @close-auto-focus="onContextCloseAutoFocus"
      >
        <ContextMenuItem
          value="Change Name"
          @click="openModalChangeName"
          @mouseover="hoverChangeName = true"
          @mouseleave="hoverChangeName = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverChangeName ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <PencilIcon class="w-3 h-3 shrink-0" />
            <span>Change name</span>
          </div>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="!isRemoteOnly(props.tab)"
          value="Change Path"
          @click="openModalChangePath"
          @mouseover="hoverChangePath = true"
          @mouseleave="hoverChangePath = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverChangePath ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <FolderOpenIcon class="w-3 h-3 shrink-0" />
            <span>Change path</span>
          </div>
        </ContextMenuItem>
        <ContextMenuItem
          value="Pin"
          @click="togglePin"
          @mouseover="hoverPin = true"
          @mouseleave="hoverPin = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverPin ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <StarIcon class="w-3 h-3 shrink-0" />
            <span>{{ props.tab.pinned ? 'Unpin' : 'Pin' }}</span>
          </div>
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger
            value="Color"
            class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
            :style="{
              color: settingsStore.colors.foreground,
            }"
          >
            <div class="flex items-center justify-start gap-1">
              <span
                v-if="props.tab.color"
                class="w-3 h-3 shrink-0 rounded-full"
                :class="`bg-${props.tab.color}-500`"
              ></span>
              <SwatchIcon v-else class="w-3 h-3 shrink-0" />
              <span>Color</span>
            </div>
          </ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent
              class="text-sm p-1 w-[200px] z-50 outline focus:!outline-primary-500 rounded-md grid grid-cols-1 gap-1 border shadow-lg"
              :style="{
                backgroundColor: settingsStore.colors.backgroundLight,
                color: settingsStore.colors.foreground,
                outlineColor: settingsStore.colors.border,
                borderColor: settingsStore.colors.border,
              }"
              :side-offset="2"
              :align-offset="-5"
            >
              <div class="flex flex-wrap gap-1 p-1">
                <ContextMenuItem
                  v-for="color in COLORS"
                  :key="`tab-color-${color}`"
                  :value="`color-${color}`"
                  :title="color"
                  @click="setColor(color)"
                  class="flex items-center justify-center p-0.5 rounded-md cursor-pointer data-[highlighted]:bg-black/10"
                >
                  <span
                    class="w-4 h-4 rounded-full transition-transform"
                    :class="[`bg-${color}-500`, { 'scale-110': props.tab.color === color }]"
                    :style="
                      props.tab.color === color
                        ? {
                            boxShadow: `0 0 0 2px ${settingsStore.colors.backgroundLight}, 0 0 0 4px ${settingsStore.colors.foreground}`,
                          }
                        : undefined
                    "
                  ></span>
                </ContextMenuItem>
              </div>
              <ContextMenuSeparator class="h-[1px] border-t border-gray-200/20" />
              <ContextMenuItem
                value="no-color"
                @click="setColor(null)"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
                :style="{
                  color: settingsStore.colors.foreground,
                }"
              >
                <SwatchIcon class="w-3 h-3 shrink-0 mr-1.5" />
                <span>None</span>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger
            value="Level"
            class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
            :style="{
              color: settingsStore.colors.foreground,
            }"
          >
            <div class="flex items-center justify-start gap-1">
              <TagIcon class="w-3 h-3 shrink-0" />
              <span>Level</span>
            </div>
          </ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent
              class="text-sm p-1 w-[200px] z-50 outline focus:!outline-primary-500 rounded-md grid grid-cols-1 gap-1 border shadow-lg"
              :style="{
                backgroundColor: settingsStore.colors.backgroundLight,
                color: settingsStore.colors.foreground,
                outlineColor: settingsStore.colors.border,
                borderColor: settingsStore.colors.border,
              }"
              :side-offset="2"
              :align-offset="-5"
            >
              <ContextMenuItem
                v-for="level in LEVELS"
                :key="`tab-level-${level}`"
                :value="`level-${level}`"
                @click="setTag(level)"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
                :style="{
                  color: settingsStore.colors.foreground,
                }"
              >
                <div class="flex items-center justify-start gap-1">
                  <CheckIcon class="w-3 h-3 shrink-0" :class="props.tab.tag === level ? 'opacity-100' : 'opacity-0'" />
                  <span class="capitalize">{{ level }}</span>
                </div>
              </ContextMenuItem>
              <ContextMenuSeparator class="h-[1px] border-t border-gray-200/20" />
              <ContextMenuItem
                value="custom-level"
                @click="openCustomTagModal"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
                :style="{
                  color: settingsStore.colors.foreground,
                }"
              >
                <div class="flex items-center justify-start gap-1">
                  <CheckIcon
                    class="w-3 h-3 shrink-0"
                    :class="props.tab.tag && !LEVELS.includes(props.tab.tag) ? 'opacity-100' : 'opacity-0'"
                  />
                  <span>Custom…</span>
                </div>
              </ContextMenuItem>
              <ContextMenuItem
                value="no-level"
                @click="setTag(null)"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
                :style="{
                  color: settingsStore.colors.foreground,
                }"
              >
                <div class="flex items-center justify-start gap-1">
                  <CheckIcon class="w-3 h-3 shrink-0" :class="{ 'opacity-0': props.tab.tag }" />
                  <span>None</span>
                </div>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger
            value="Move to folder"
            class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
            :style="{
              color: settingsStore.colors.foreground,
            }"
          >
            <div class="flex items-center justify-start gap-1">
              <FolderIcon class="w-3 h-3 shrink-0" />
              <span>Move to folder</span>
            </div>
          </ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent
              class="text-sm p-1 w-[200px] z-50 outline focus:!outline-primary-500 rounded-md grid grid-cols-1 gap-1 border shadow-lg"
              :style="{
                backgroundColor: settingsStore.colors.backgroundLight,
                color: settingsStore.colors.foreground,
                outlineColor: settingsStore.colors.border,
                borderColor: settingsStore.colors.border,
              }"
              :side-offset="2"
              :align-offset="-5"
            >
              <ContextMenuItem
                value="new-folder"
                @click="openNewFolderModal"
                @mouseover="hoverNewFolder = true"
                @mouseleave="hoverNewFolder = false"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer"
                :style="{
                  color: settingsStore.colors.foreground,
                  backgroundColor: hoverNewFolder
                    ? settingsStore.colors.background
                    : settingsStore.colors.backgroundLight,
                }"
              >
                <FolderPlusIcon class="w-3 h-3 shrink-0 mr-1.5" />
                <span>New folder…</span>
              </ContextMenuItem>
              <ContextMenuSeparator
                v-if="foldersStore.folders.length > 0"
                class="h-[1px] border-t border-gray-200/20"
              />
              <ContextMenuItem
                v-for="folder in foldersStore.folders"
                :key="folder.id"
                :value="`folder-${folder.id}`"
                :disabled="props.tab.folder_id === folder.id"
                @click="moveToFolder(folder.id)"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer data-[highlighted]:bg-black/10"
                :style="{
                  color: settingsStore.colors.foreground,
                  opacity: props.tab.folder_id === folder.id ? 0.4 : 1,
                }"
              >
                <FolderIcon class="w-3 h-3 shrink-0 mr-1.5 opacity-70" />
                <span class="truncate">{{ folder.name }}</span>
              </ContextMenuItem>
              <ContextMenuSeparator
                v-if="foldersStore.folders.length > 0 && props.tab.folder_id"
                class="h-[1px] border-t border-gray-200/20"
              />
              <ContextMenuItem
                v-if="props.tab.folder_id"
                value="no-folder"
                @click="moveToFolder(null)"
                @mouseover="hoverNoFolder = true"
                @mouseleave="hoverNoFolder = false"
                class="group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer"
                :style="{
                  color: settingsStore.colors.foreground,
                  backgroundColor: hoverNoFolder
                    ? settingsStore.colors.background
                    : settingsStore.colors.backgroundLight,
                }"
              >
                <span>No folder</span>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuItem
          value="Duplicate"
          @click="duplicateTab"
          @mouseover="hoverDuplicate = true"
          @mouseleave="hoverDuplicate = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverDuplicate ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <DocumentDuplicateIcon class="w-3 h-3 shrink-0" />
            <span>Duplicate</span>
          </div>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="!isRemoteOnly(props.tab)"
          value="Go to folder"
          @click="goToFolder"
          @mouseover="hoverGoToFolder = true"
          @mouseleave="hoverGoToFolder = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverGoToFolder ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <ArrowTopRightOnSquareIcon class="w-3 h-3 shrink-0" />
            <span class="truncate">
              Go to folder<span v-if="lastFolderName">&nbsp;"{{ lastFolderName }}"</span>
            </span>
          </div>
        </ContextMenuItem>
        <ContextMenuSeparator class="h-[1px] border-t border-gray-200/20" />
        <ContextMenuItem
          value="Archive project"
          @click="archiveTab"
          @mouseover="hoverArchiveTab = true"
          @mouseleave="hoverArchiveTab = false"
          :class="['group flex w-full items-center rounded-md py-1 px-2 text-xs min-w-[100px] truncate cursor-pointer']"
          :style="{
            color: settingsStore.colors.foreground,
            backgroundColor: hoverArchiveTab ? settingsStore.colors.background : settingsStore.colors.backgroundLight,
          }"
        >
          <div class="flex items-center justify-start gap-1">
            <ArchiveBoxIcon class="w-3 h-3 shrink-0" />
            <span>Archive</span>
          </div>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
  <RenameTabModal ref="changeNameProject" :tab="tab" />
  <ChangePathModal v-if="!isRemoteOnly(props.tab)" ref="changePathProject" :tab="tab" @confirm="changePath" />
  <NewFolderModal ref="newFolderModal" @created="onFolderCreated" />
  <PromptModal
    ref="customTagModal"
    title="Custom level"
    label="Level"
    id="tabLevel"
    :initial-value="props.tab.tag ?? ''"
    placeholder="e.g. canary"
    confirm-text="Save"
    @confirm="setTag"
  />
</template>
