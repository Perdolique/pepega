<template>
  <div :class="$style.component">
    <NuxtLink to="/notifications" :class="$style.back">‹ Notifications</NuxtLink>
    <h1>Stream online notifications</h1>

    <div v-if="hasError || destinationError" :class="$style.feedback">
      <p role="alert">{{ hasError ? 'Could not load notifications.' : 'Could not load the current Telegram channel.' }}</p>
      <ActionControl variant="secondary" :busy="isFetching || isFetchingDestinations" @click="refreshRule">
        Try again
      </ActionControl>
    </div>

    <p v-if="isInitialLoading" role="status">Loading notifications…</p>

    <template v-else-if="notification">
      <TelegramDraftEditor
        :key="editorKey"
        :notification-id="notification.id"
        :destination="destination"
        :is-rule-active="notification.isActive"
        :rule-loaded="hasLoadedDestinations"
        @confirmed="refreshRule"
      >
        <template #legacy="{ message }">
          <details v-if="hasLoadedDestinations && !destination" :class="$style.legacy">
            <summary>Use a previously verified channel</summary>
            <TelegramChannels v-model="selectedChannel" />

            <ActionControl
              variant="secondary"
              :busy="isCreatingNotification || selectedChannel === null"
              @click="onCreateNotificationClick(message)"
            >
              Create notification
            </ActionControl>
          </details>
        </template>
      </TelegramDraftEditor>

      <ActionControl variant="secondary" :busy="isDeletingNotification" @click="deleteNotification('stream.online')">
        Delete notification
      </ActionControl>
    </template>

    <template v-else-if="notification === null">
      <p>No stream online notifications are set up yet.</p>

      <ActionControl :busy="isInitializing" @click="initNotifications('stream.online')">
        Create notification
      </ActionControl>
    </template>
  </div>
</template>

<script setup lang="ts">
  import { NuxtLink } from '#components'
  import { definePageMeta, useHead } from '#imports'
  import { defaultAnnouncementMessage } from '~~/constants'
  import { getNotificationByType } from '~/composables/queries/notifications'
  import { getByNotificationId } from '~/composables/queries/notification/destinations'
  import { useDeleteNotification, useInitNotifications } from '~/composables/mutations/notifications'
  import { useCreateTelegramNotification } from '~/composables/mutations/notification/destinations'
  import ActionControl from '~/components/ui/ActionControl.vue'
  import TelegramDraftEditor from '~/components/pages/notifications/stream-online/TelegramDraftEditor.vue'
  import TelegramChannels from '~/components/pages/notifications/stream-online/TelegramChannels.vue'
  import { computed, ref } from 'vue'
  import { useQuery } from '@tanstack/vue-query'
  import { useQueryFeedback } from '~/composables/use-query-feedback'
  import { useUserStore } from '~/stores/user'

  definePageMeta({
    layout: 'paper',
    paperContent: true
  })

  useHead({ title: 'Stream online notifications | Pepega' })

  const user = useUserStore()
  const { deleteNotification, isPending: isDeletingNotification } = useDeleteNotification()
  const { initNotifications, isPending: isInitializing } = useInitNotifications()
  const { createNotification, isPending: isCreatingNotification } = useCreateTelegramNotification()
  const selectedChannel = ref<number | null>(null)
  const queryOptions = getNotificationByType('stream.online')
  const { data: notification, error, isPending, isFetching, refetch } = useQuery(queryOptions)

  const destinationOptions = computed(() => {
    const options = getByNotificationId(notification.value?.id ?? 0)

    return {
      ...options,
      enabled: options.enabled && Boolean(notification.value)
    }
  })

  const {
    data: destinations,
    error: destinationError,
    isFetching: isFetchingDestinations,
    refetch: refetchDestinations
  } = useQuery(destinationOptions)

  const destination = computed(() => destinations.value?.find(({ config }) => config.type === 'telegram'))
  const hasLoadedDestinations = computed(() => destinations.value !== undefined && !destinationError.value)
  const editorKey = computed(() => `${user.userId}:${notification.value?.id}`)

  const { hasError } = useQueryFeedback({
    error,
    isFetching,
    queryKey: queryOptions.queryKey
  })

  const isInitialLoading = computed(() => isPending.value && !hasError.value)

  function refreshRule() {
    void refetch()

    if (notification.value) {
      void refetchDestinations()
    }
  }

  function onCreateNotificationClick(draftMessage: string) {
    if (!notification.value || selectedChannel.value === null) {
      return
    }

    const message = draftMessage || defaultAnnouncementMessage

    createNotification({
      message,
      notificationId: notification.value.id,
      telegramChannelId: selectedChannel.value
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

    h1 {
      margin: 0;
      font: 800 var(--ui-font-size-title)/1.15 var(--ui-font-display);
    }

    > section {
      width: 100%;
    }
  }

  .back {
    color: var(--ui-color-muted);
    font-size: var(--ui-font-size-small);
    font-weight: 700;
  }

  .legacy > summary {
    cursor: pointer;
  }

  .legacy > * + * {
    margin-top: var(--ui-spacing-md);
  }

  .feedback {
    display: grid;
    justify-items: start;
    gap: var(--ui-spacing-sm);
    color: var(--ui-color-danger);
  }
</style>
