<template>
  <div :class="$style.component">
    <NuxtLink to="/notifications" :class="$style.back">‹ Notifications</NuxtLink>
    <div :class="$style.heading">
      <h1>Stream online notifications</h1>
      <p v-if="notification === null">Send a Telegram message when your Twitch stream goes live.</p>
    </div>

    <div v-if="error" :class="$style.feedback">
      <p role="alert">Could not load your notification settings.</p>
      <ActionControl variant="secondary" :busy="isFetching" @click="refresh">Try again</ActionControl>
    </div>
    <p v-if="isInitialLoading && !error" role="status">Loading notification settings…</p>

    <TelegramDraftEditor
      v-if="showEditor"
      :key="user.userId ?? undefined"
      :notification-id="notification?.id"
      :destination="destination"
      :channel-title="channelTitle"
      :twitch-channel="notification?.twitchChannel ?? ''"
      :is-active="isActive"
      :is-updating="isUpdating"
      :rule-loaded="ruleLoaded"
      :initialise="initialise"
      :save-linked-message="saveLinkedMessage"
      :toggle-linked-rule="toggleLinkedRule"
      @confirmed="refresh"
    />

    <AnnouncementDelivery
      v-if="channelTitle && destination"
      :active="isActive"
      :destination="destination"
      :twitch-status="notification?.twitchStatus"
      @updated="refresh"
    />
  </div>
</template>

<script setup lang="ts">
  import { NuxtLink } from '#components'
  import { definePageMeta, useHead } from '#imports'
  import { useInitNotifications } from '~/composables/mutations/notifications'
  import { useStreamOnlineNotification } from '~/composables/use-stream-online-notification'
  import ActionControl from '~/components/ui/ActionControl.vue'
  import TelegramDraftEditor from '~/components/pages/notifications/stream-online/TelegramDraftEditor.vue'
  import AnnouncementDelivery from '~/components/pages/notifications/stream-online/AnnouncementDelivery.vue'
  import { computed, ref, watch } from 'vue'
  import { useUserStore } from '~/stores/user'

  definePageMeta({
    layout: 'paper',
    paperContent: true
  })

  useHead({ title: 'Stream online notifications | Pepega' })

  const user = useUserStore()
  const { mutateAsync: initNotifications } = useInitNotifications()

  const {
    notification, destination, channelTitle, isActive, isLoaded, error, isFetching, isUpdating, updateDestination, refresh
  } = useStreamOnlineNotification()

  const showEditor = ref(false)
  const ruleLoaded = computed(() => isLoaded.value && !error.value)
  const isInitialLoading = computed(() => !showEditor.value && !ruleLoaded.value)

  watch(ruleLoaded, (loaded) => {
    if (loaded) {
      showEditor.value = true
    }
  }, { immediate: true })

  async function initialise() {
    const rule = notification.value ?? await initNotifications('stream.online')

    return rule.id
  }

  function linkedDestination() {
    const notificationId = notification.value?.id
    const destinationId = destination.value?.id

    if (!notificationId || !destinationId) {
      throw new Error('Missing notification destination')
    }

    return {
      notificationId,
      destinationId
    }
  }

  async function saveLinkedMessage(message: string) {
    const target = linkedDestination()

    await updateDestination({
      ...target,
      message
    })
  }

  async function toggleLinkedRule(isActive: boolean) {
    const target = linkedDestination()

    await updateDestination({
      ...target,
      isActive
    })
  }

</script>

<style module>
  .component {
    display: grid;
    gap: var(--ui-spacing-xl);
    justify-items: start;
    min-width: 0;
    width: 100%;

    > section {
      width: 100%;
    }
  }

  .heading {
    display: grid;
    gap: var(--ui-spacing-sm);

    h1 {
      margin: 0;
      font: 800 var(--ui-font-size-title)/1.15 var(--ui-font-display);
    }

    p {
      margin: 0;
      color: var(--ui-color-muted);
    }
  }

  .back {
    color: var(--ui-color-muted);
    font-size: var(--ui-font-size-small);
    font-weight: 700;
  }

  .feedback {
    display: grid;
    justify-items: start;
    gap: var(--ui-spacing-sm);
    color: var(--ui-color-danger);
  }
</style>
