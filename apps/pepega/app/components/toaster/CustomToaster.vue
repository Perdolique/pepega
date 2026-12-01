<template>
  <TransitionGroup
    name="toaster"
    tag="div"
    aria-live="polite"
    aria-relevant="additions"
    :class="$style.component"
  >
    <CustomToast
      v-for="{ id, message, duration, title } in toasts"
      :key="id"
      :message="message"
      :title="title"
      :toast-id="id"
      :duration="duration"
    />
  </TransitionGroup>
</template>

<script lang="ts" setup>
  import { useStack } from '@vuetify/v0/composables'
  import { watch, watchPostEffect } from 'vue'
  import useToaster from '~/composables/use-toaster'
  import { useUserStore } from '~/stores/user'
  import CustomToast from './CustomToast.vue'

  const { toasts, showPendingToasts, clearToasts } = useToaster()
  const { isActive: hasOpenOverlay } = useStack()
  const userStore = useUserStore()

  // Let each toast start its timer when it can be read outside the native dialog.
  watchPostEffect(() => {
    if (import.meta.client && !hasOpenOverlay.value) {
      showPendingToasts()
    }
  })

  watch(() => userStore.userId, clearToasts, { flush: 'sync' })
</script>

<style>
  .toaster-move {
    transition: transform var(--transition-normal);
  }

  .toaster-enter-active,
  .toaster-leave-active {
    transition:
      transform var(--transition-normal),
      opacity var(--transition-normal);
  }

  .toaster-enter-from,
  .toaster-leave-to {
    opacity: 0;
    transform: translateX(100%);
  }

  .toaster-leave-active {
    position: absolute;
    right: 0;
  }
</style>

<style module>
  .component {
    position: fixed;
    pointer-events: none;
    top: 0;
    right: 0;
    padding: var(--spacing-24);
  }
</style>
