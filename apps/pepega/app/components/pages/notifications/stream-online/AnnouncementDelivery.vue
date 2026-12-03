<template>
  <section :class="$style.component" :aria-labelledby="headingId">
    <h2 :id="headingId">Delivery</h2>

    <div :class="$style.detail">
      <strong>Readiness</strong>
      <p>{{ readiness }}</p>
      <ActionControl v-if="canReconnectTwitch" variant="secondary" :busy="busy" @click="reconnectTwitch">
        {{ twitchStatus === 'not_active' ? 'Connect Twitch' : 'Reconnect Twitch' }}
      </ActionControl>
    </div>

    <div :class="$style.detail">
      <strong>Last announcement</strong>
      <p>
        {{ lastDelivery ? labels[lastDelivery.status] : 'No announcements yet.' }}
        <time v-if="confirmedDate && lastDelivery?.confirmedAt" :datetime="lastDelivery.confirmedAt">{{ confirmedDate }}</time>
      </p>
      <details v-if="lastDelivery?.canRetry && lastDelivery.status === 'unknown'">
        <summary>Retry delivery</summary>
        <p>Check the channel in Telegram first. The announcement may already be there.</p>
        <ActionControl variant="secondary" :busy="busy" @click="retry">Send again</ActionControl>
      </details>
      <ActionControl v-else-if="lastDelivery?.canRetry" variant="secondary" :busy="busy" @click="retry">
        Retry delivery
      </ActionControl>
    </div>

    <p v-if="feedback" :role="isError ? 'alert' : 'status'">{{ feedback }}</p>
  </section>
</template>

<script setup lang="ts">
  import { computed, ref, useId } from 'vue'
  import { $fetch } from 'ofetch'
  import type { NotificationDestinationModel } from '#shared/models/notifications'
  import type { WebhookStatus } from '#shared/models/webhooks'
  import ActionControl from '~/components/ui/ActionControl.vue'

  interface Props {
    active: boolean;
    destination: NotificationDestinationModel;
    twitchStatus?: WebhookStatus;
  }

  interface Emits {
    updated: [];
  }

  const { active, destination, twitchStatus } = defineProps<Props>()
  const emit = defineEmits<Emits>()
  const headingId = useId()
  const busy = ref(false)
  const isError = ref(false)
  const feedback = ref('')
  const lastDelivery = computed(() => destination.lastDelivery)
  const canReconnectTwitch = computed(() => twitchStatus === 'not_active' || twitchStatus === 'failed' || twitchStatus === 'revoked')

  const labels = {
    pending: 'Waiting to send.',
    sending: 'Sending…',
    sent: 'Posted.',
    failed: 'Could not post to Telegram.',
    unknown: 'Telegram did not confirm delivery.',
    skipped: 'Skipped.'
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

  const readiness = computed(() => {
    if (destination.connection?.accessLost) {
      return 'Pepega lost permission to post in Telegram. Reconnect the channel above.'
    }

    if (twitchStatus === 'pending') {
      return 'Waiting for Twitch to verify the connection.'
    }

    if (canReconnectTwitch.value) {
      return 'Twitch needs to be connected before new announcements can post.'
    }

    return active ? 'Ready to post when you go live.' : 'Notifications are paused.'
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
    gap: var(--ui-spacing-lg);
    padding: var(--ui-spacing-lg);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-card);
    background-color: var(--ui-color-surface);

    h2,
    p {
      margin: 0;
    }

    h2 {
      font: 800 1.5rem/1.2 var(--ui-font-display);
    }

    summary {
      cursor: pointer;
    }

    details > * + * {
      margin-top: var(--ui-spacing-sm);
    }
  }
</style>
