<template>
  <div v-if="showStatus" :class="$style.component">
    <p v-if="isTwitchPending" role="status">Waiting for Twitch to verify the connection.</p>
    <div v-else-if="canReconnectTwitch" :class="$style.detail">
      <p>Connect Twitch to post new announcements.</p>
      <ActionControl variant="secondary" :busy="busy" @click="reconnectTwitch">
        {{ twitchStatus === 'not_active' ? 'Connect Twitch' : 'Reconnect Twitch' }}
      </ActionControl>
    </div>

    <div v-if="lastDelivery" :class="$style.detail">
      <p v-if="confirmedDate && lastDelivery.confirmedAt">
        Last posted <time :datetime="lastDelivery.confirmedAt">{{ confirmedDate }}</time>
      </p>
      <p v-else>{{ labels[lastDelivery.status] }}</p>
      <details v-if="lastDelivery.canRetry && lastDelivery.status === 'unknown'">
        <summary>Retry delivery</summary>
        <p>Check the channel in Telegram first. The announcement may already be there.</p>
        <ActionControl variant="secondary" :busy="busy" @click="retry">Send again</ActionControl>
      </details>
      <ActionControl v-else-if="lastDelivery.canRetry" variant="secondary" :busy="busy" @click="retry">
        Retry delivery
      </ActionControl>
    </div>

    <p v-if="feedback" :role="isError ? 'alert' : 'status'">{{ feedback }}</p>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { $fetch } from 'ofetch'
  import type { NotificationDestinationModel } from '#shared/models/notifications'
  import type { WebhookStatus } from '#shared/models/webhooks'
  import ActionControl from '~/components/ui/ActionControl.vue'

  interface Props {
    destination: NotificationDestinationModel;
    twitchStatus?: WebhookStatus;
  }

  interface Emits {
    updated: [];
  }

  const { destination, twitchStatus } = defineProps<Props>()
  const emit = defineEmits<Emits>()
  const busy = ref(false)
  const isError = ref(false)
  const feedback = ref('')
  const lastDelivery = computed(() => destination.lastDelivery)
  const isTwitchPending = computed(() => twitchStatus === 'pending')
  const canReconnectTwitch = computed(() => twitchStatus === 'not_active' || twitchStatus === 'failed' || twitchStatus === 'revoked')
  const showStatus = computed(() => isTwitchPending.value || canReconnectTwitch.value || lastDelivery.value || feedback.value)

  const labels = {
    pending: 'Waiting to send.',
    sending: 'Sending…',
    sent: 'Last announcement was posted.',
    failed: 'Could not post to Telegram.',
    unknown: 'Telegram did not confirm delivery.',
    skipped: 'Last announcement was skipped.'
  }

  const timeFormat = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short'
  })

  const confirmedDate = computed(() => {
    const timestamp = lastDelivery.value?.confirmedAt

    if (!timestamp) {
      return
    }

    return timeFormat.format(new Date(timestamp))
  })

  async function runAction(action: () => Promise<unknown>, success: string, failure: string) {
    if (busy.value) {
      return
    }

    busy.value = true
    feedback.value = ''
    isError.value = false

    try {
      await action()

      feedback.value = success
    } catch (error) {
      console.error('Announcement delivery action failed', error)

      feedback.value = failure
      isError.value = true
    } finally {
      busy.value = false

      emit('updated')
    }
  }

  function reconnectTwitch() {
    return runAction(async () => {
      const result = await $fetch('/api/notifications/subscription', { method: 'POST' })

      if (result.status === 'failed') {
        throw new Error('Twitch registration rejected')
      }
    }, 'Twitch connection requested.', 'Could not connect Twitch. Please try again.')
  }

  function retry() {
    const id = lastDelivery.value?.id

    if (id) {
      const url = `/api/notifications/deliveries/${id}/retry`

      return runAction(() => $fetch(url, { method: 'POST' }), 'Delivery queued.', 'Could not retry delivery.')
    }

    return
  }
</script>

<style module>
  .component,
  .detail {
    display: grid;
    justify-items: start;
    gap: var(--ui-spacing-sm);
    min-width: 0;
  }

  .component {
    gap: var(--ui-spacing-md);
    color: var(--ui-color-muted);
    font-size: var(--ui-font-size-small);

    p {
      margin: 0;
    }

    [role="alert"] {
      color: var(--ui-color-danger);
    }

    summary {
      cursor: pointer;
    }

    details > * + * {
      margin-top: var(--ui-spacing-sm);
    }
  }
</style>
