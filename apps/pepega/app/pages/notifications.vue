<template>
  <div :class="$style.component">
    <template v-if="user.isStreamer">
      <h1>Notifications</h1>

      <section :class="$style.card" aria-labelledby="streamOnlineHeading">
        <div :class="$style.heading">
          <h2 id="streamOnlineHeading">Stream online</h2>
          <NotificationSwitch v-if="channelTitle" :active="isActive" :busy="isUpdating" @change="changeRule" />
          <strong v-else-if="isLoaded && !error" :class="$style.note">Not set up</strong>
        </div>

        <p v-if="error" :class="$style.error" role="alert">Could not load your notification settings.</p>
        <ActionControl v-if="error" variant="secondary" :busy="isFetching" @click="refresh">Try again</ActionControl>
        <p v-else-if="!isLoaded" role="status">Loading notification settings…</p>

        <template v-else>
          <p v-if="channelTitle" :class="$style.note">Telegram · {{ channelTitle }}</p>
          <p v-else :class="$style.note">Send a Telegram message when your Twitch stream goes live.</p>
          <p v-if="updateError" :class="$style.error" role="alert">{{ updateError }}</p>

          <ActionControl v-if="channelTitle" :to="announcementEditorPath" variant="secondary">Settings</ActionControl>
          <ActionControl v-else :to="announcementEditorPath">Set up notifications</ActionControl>
        </template>
      </section>
    </template>

    <NotStreamerPlaceholder v-else />
  </div>
</template>

<script setup lang="ts">
  import { announcementEditorPath } from '@pepega/telegram/announcement-draft'
  import { definePageMeta, useHead } from '#imports'
  import { ref, watch } from 'vue'
  import { useUserStore } from '~/stores/user'
  import { useStreamOnlineNotification } from '~/composables/use-stream-online-notification'
  import NotStreamerPlaceholder from '~/components/NotStreamerPlaceholder.vue'
  import ActionControl from '~/components/ui/ActionControl.vue'
  import NotificationSwitch from '~/components/ui/NotificationSwitch.vue'

  const user = useUserStore()
  const updateError = ref('')

  const {
    notification, destination, channelTitle, isActive, isLoaded, error, isFetching, isUpdating, updateDestination, refresh
  } = useStreamOnlineNotification()

  definePageMeta({
    layout: 'paper',
    paperContent: true
  })

  useHead({ title: 'Notifications | Pepega' })

  watch(() => user.userId, () => {
    updateError.value = ''
  })

  async function changeRule(isActive: boolean) {
    const notificationId = notification.value?.id
    const destinationId = destination.value?.id

    if (!notificationId || !destinationId) {
      return
    }

    updateError.value = ''

    try {
      await updateDestination({
        notificationId,
        destinationId,
        isActive
      })
    } catch (error) {
      console.error('Could not change announcement delivery', error)

      updateError.value = 'Could not update notifications. Please try again.'
    }
  }
</script>

<style module>
  .component,
  .card {
    display: grid;
    gap: var(--ui-spacing-xl);
    min-width: 0;
  }

  .component h1 {
    margin: 0;
    font: 800 var(--ui-font-size-title)/1.15 var(--ui-font-display);
  }

  .card {
    justify-items: start;
    gap: var(--ui-spacing-lg);
    padding: var(--ui-spacing-xl);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-card);
    background-color: var(--ui-color-surface);
    box-shadow: var(--ui-shadow-panel);

    h2 {
      margin: 0;
      font: 800 1.5rem/1.2 var(--ui-font-display);
    }

    p {
      margin: 0;
      overflow-wrap: anywhere;
    }

    @media (width < 640px) {
      padding: var(--ui-spacing-lg);
    }
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-spacing-md);
    width: 100%;

    strong {
      font-size: var(--ui-font-size-small);
    }
  }

  .note {
    color: var(--ui-color-muted);
  }

  .error {
    color: var(--ui-color-danger);
  }
</style>
