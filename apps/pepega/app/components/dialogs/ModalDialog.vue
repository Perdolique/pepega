<template>
  <Dialog.Root
    :model-value="isNativeOpen"
    @update:model-value="ignoreNativeModelUpdate"
  >
    <Dialog.Content
      :class="$style.component"
      :data-pepega-modal="open"
      :close-on-click-outside="false"
      @cancel.prevent="requestClose"
      @close="onNativeClose"
    >
      <template v-if="hasPanel">
        <Transition
          appear
          :enter-active-class="$style.enterActive"
          :leave-active-class="$style.leaveActive"
          :enter-from-class="$style.hidden"
          :leave-to-class="$style.hidden"
          @after-leave="finishClose"
        >
          <div
            v-show="open"
            ref="panel"
            :class="$style.panel"
            tabindex="-1"
          >
            <Dialog.Title
              :autofocus="focusTitle"
              :tabindex="focusTitle ? -1 : undefined"
            >
              {{ title }}
            </Dialog.Title>

            <slot />
          </div>
        </Transition>
      </template>
    </Dialog.Content>
  </Dialog.Root>
</template>

<script lang="ts" setup>
  import { Dialog } from '@vuetify/v0/components'
  import { useClickOutside, useFocusTrap, useToggleScope } from '@vuetify/v0/composables'
  import { computed, shallowRef, useTemplateRef, watch } from 'vue'

  interface Props {
    title: string;
    focusTitle?: boolean;
  }

  type Emits = (event: 'closed') => void

  defineProps<Props>()

  const emit = defineEmits<Emits>()
  const open = defineModel<boolean>({ required: true })
  const panel = useTemplateRef('panel')
  const isNativeOpen = shallowRef(false)

  // Keep the panel and native modality until the leave animation finishes.
  const hasPanel = computed(() => open.value || isNativeOpen.value)

  useFocusTrap(panel, {
    active: isNativeOpen,
    initial: false,
    restore: false
  })

  function requestClose() {
    open.value = false
  }

  // Wait until the title and autofocus target have mounted before calling showModal.
  watch(() => panel.value !== null && open.value, (hasOpenPanel) => {
    if (hasOpenPanel) {
      isNativeOpen.value = true
    }
  }, { flush: 'post' })

  useToggleScope(() => open.value, () => {
    useClickOutside(panel, (event) => {
      if (
        event instanceof PointerEvent &&
        event.button === 0 &&
        !event.ctrlKey &&
        event.target === panel.value?.parentElement
      ) {
        requestClose()
      }
    }, { bounds: true })
  })

  function ignoreNativeModelUpdate() {
    // Keep the root controlled. Vuetify also writes false for a queued native close.
  }

  function finishClose() {
    if (!open.value) {
      isNativeOpen.value = false
    }
  }

  function onNativeClose() {
    if (!open.value && !isNativeOpen.value) {
      emit('closed')
    }
  }
</script>

<style>
  html:has(dialog[data-pepega-modal][open]) {
    overflow: hidden;
  }
</style>

<style module>
  .component {
    --dialog-enter-duration: 200ms;
    --dialog-leave-duration: 150ms;
    --dialog-enter-easing: cubic-bezier(0.25, 0.1, 0.25, 1);
    --dialog-leave-easing: var(--easing-fast-out-slow-in);

    position: fixed;
    inset: 0;
    margin: auto;
    max-inline-size: calc(100vw - 32px);
    max-block-size: calc(100dvh - 32px);
    overflow: visible;
    color: var(--color-text);
  }

  .component::backdrop {
    background-color: transparent;
    backdrop-filter: blur(0);
    transition:
      background-color var(--dialog-leave-duration) var(--dialog-leave-easing),
      backdrop-filter var(--dialog-leave-duration) var(--dialog-leave-easing);
  }

  .component[data-pepega-modal="true"]::backdrop {
    background-color: var(--overlay-color-background);
    backdrop-filter: var(--overlay-backdrop-filter);
    transition-duration: var(--dialog-enter-duration);
    transition-timing-function: var(--dialog-enter-easing);

    @starting-style {
      background-color: transparent;
      backdrop-filter: blur(0);
    }
  }

  .panel {
    display: grid;
    row-gap: var(--spacing-16);
    min-inline-size: min(var(--dialog-min-width), calc(100vw - 32px));
    max-block-size: min(85dvh, calc(100dvh - 32px));
    overflow: auto;
    overscroll-behavior: contain;
    background-color: var(--dialog-color-background);
    border-radius: var(--dialog-border-radius);
    padding: var(--dialog-padding);
    border: 1px solid var(--dialog-color-border);
  }

  .enterActive {
    transition:
      opacity var(--dialog-enter-duration) var(--dialog-enter-easing),
      scale var(--dialog-enter-duration) var(--dialog-enter-easing);
  }

  .leaveActive {
    transition:
      opacity var(--dialog-leave-duration) var(--dialog-leave-easing),
      scale var(--dialog-leave-duration) var(--dialog-leave-easing);
  }

  .hidden {
    opacity: 0;
    scale: 0.95;
  }

  @media (prefers-reduced-motion: reduce) {
    .enterActive,
    .leaveActive,
    .component::backdrop,
    .component[data-pepega-modal="true"]::backdrop {
      transition: none;
    }
  }
</style>
