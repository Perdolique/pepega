<template>
  <section :class="$style.component" aria-label="Announcement editor">
    <template v-if="unavailable">
      <p role="alert">This draft is unavailable.</p>

      <NuxtLink :to="announcementEditorPath">Open announcement settings</NuxtLink>
    </template>

    <template v-else-if="readStatus === 401">
      <p role="alert">Your session has ended. Sign in to open your draft.</p>
      <a :href="route.fullPath">Sign in again</a>
    </template>

    <template v-else>
      <div :class="$style.messageField">
        <label :for="messageId">Notification message</label>

        <div :class="$style.messageBox" :data-saved="isMessageReadOnly">
          <textarea
            :id="messageId"
            :value="displayMessage"
            :placeholder="defaultAnnouncementMessage"
            :readonly="isMessageReadOnly"
            :maxlength="limits.notificationMessageLength"
            @input="onMessageInput"
          ></textarea>

          <span :class="$style.counter">{{ displayMessage.length }} / {{ limits.notificationMessageLength }}</span>
        </div>

        <small v-if="showDefaultMessage">A blank message uses the default shown above.</small>
      </div>

      <section ref="destinationSection" :class="$style.destination" :aria-labelledby="destinationId">
        <h2 :id="destinationId" ref="destinationHeading" tabindex="-1">Telegram channel</h2>

        <p v-if="currentChannel">Current channel: <strong>{{ currentChannel }}</strong></p>
        <p v-if="isPaused">Notification paused</p>
        <p v-if="isRestoring">Loading your saved draft…</p>
        <p v-if="statusText" role="status">{{ statusText }}</p>

        <template v-if="hasReadError || actionError">
          <p role="alert">{{ actionError || 'Could not load the Telegram status.' }}</p>

          <ActionControl
            v-if="hasReadError"
            variant="secondary"
            :busy="isFetching || Boolean(busy)"
            @click="refresh"
          >
            Check status
          </ActionControl>
        </template>

        <template v-if="canStart">
          <p v-if="!currentChannel">Choose where to send the announcement.</p>

          <div :class="$style.actions">
            <ActionControl variant="telegram" :busy="Boolean(busy) || !ruleLoaded" @click="openTelegram">
              <template #icon><TelegramIcon /></template>
              Open Telegram
            </ActionControl>

            <div :class="$style.desktop">
              <ActionControl variant="secondary" :busy="Boolean(busy) || !ruleLoaded" @click="openQr">
                Scan with your phone
              </ActionControl>
            </div>
          </div>

          <slot v-if="!pendingId" name="legacy" :message="displayMessage" />
        </template>

        <div v-if="startUrl" :class="$style.handoff">
          <div :class="$style.actions">
            <ActionControl :to="startUrl" variant="telegram" external target="_blank" rel="noopener noreferrer">
              <template #icon><TelegramIcon /></template>
              Open Telegram
            </ActionControl>

            <ActionControl variant="secondary" :busy="Boolean(busy)" @click="runAction('cancel')">
              Cancel
            </ActionControl>
          </div>

          <details v-if="qrCode" :class="$style.desktop" :open="showQr">
            <summary>Scan with your phone</summary>

            <img :src="qrCode" alt="QR code for the Open Telegram link" width="154" height="154" />
          </details>
        </div>

        <template v-if="status === 'awaiting_confirmation' && draft?.candidate">
          <div :class="$style.channelPair">
            <p><strong>Twitch</strong> · {{ twitchName }}</p>
            <p><strong>Telegram</strong> · {{ draft.candidate.title }}</p>
          </div>

          <ActionControl :busy="Boolean(busy) || !ruleLoaded" @click="runAction('confirm')">
            {{ confirmLabel }}
          </ActionControl>
        </template>

        <div v-if="canCancel && !startUrl" :class="$style.actions">
          <ActionControl variant="secondary" :busy="Boolean(busy)" @click="runAction('cancel')">
            Cancel
          </ActionControl>
        </div>

        <div v-if="canRetry || status === 'confirmed'" :class="$style.actions">
          <ActionControl v-if="canRetry" :busy="Boolean(busy)" @click="runAction('restart')">Try again</ActionControl>
          <ActionControl variant="secondary" :busy="Boolean(busy)" @click="runAction('edit')">Edit message</ActionControl>
        </div>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
  import { announcementEditorPath } from '@pepega/telegram/announcement-draft'
  import { NuxtLink } from '#components'
  import { useRoute } from '#imports'
  import { renderSVG } from 'uqr'
  import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
  import type { NotificationDestinationModel } from '#shared/models/notifications'
  import { defaultAnnouncementMessage, limits } from '~~/constants'
  import ActionControl from '~/components/ui/ActionControl.vue'
  import TelegramIcon from '~/components/ui/TelegramIcon.vue'
  import { isLiveTelegramDraft, useTelegramDraft } from '~/composables/use-telegram-draft'

  interface Props {
    notificationId: number;
    destination?: NotificationDestinationModel;
    isRuleActive: boolean;
    ruleLoaded: boolean;
  }

  interface Emits {
    confirmed: [];
  }

  const { notificationId, destination, isRuleActive, ruleLoaded } = defineProps<Props>()
  const emit = defineEmits<Emits>()
  const route = useRoute()
  const messageId = useId()
  const destinationId = useId()
  const destinationSection = useTemplateRef('destinationSection')
  const destinationHeading = useTemplateRef('destinationHeading')
  const showQr = ref(false)

  const {
    draft, pendingId, routeDraftId, unavailable, readStatus, error, isFetching, ready,
    canStart, busy, actionError, displayMessage, updateMessage, runAction, refresh
  } = useTelegramDraft(notificationId, () => destination?.message ?? '')

  const status = computed(() => draft.value?.status)
  const canCancel = computed(() => isLiveTelegramDraft(draft.value))
  const canRetry = computed(() => status.value === 'cancelled' || status.value === 'expired' || status.value === 'failed')
  const isRestoring = computed(() => Boolean(routeDraftId.value) && !draft.value && !error.value)
  const isMessageReadOnly = computed(() => !ready.value || Boolean(routeDraftId.value) || Boolean(pendingId.value))
  const showDefaultMessage = computed(() => displayMessage.value === '' && !isRestoring.value)
  const hasReadError = computed(() => Boolean(error.value) && !(readStatus.value === 404 && canStart.value))
  const startUrl = computed(() => canCancel.value ? draft.value?.startUrl : null)

  const qrCode = computed(() => {
    if (!startUrl.value) {
      return
    }

    const svg = renderSVG(startUrl.value, {
      border: 4,
      blackColor: '#000000',
      whiteColor: '#ffffff'
    })

    const encoded = encodeURIComponent(svg)

    return `data:image/svg+xml,${encoded}`
  })

  const currentChannel = computed(() => {
    const connection = destination?.connection

    if (connection?.type === 'confirmed') {
      return connection.title
    }

    if (connection?.type === 'legacy') {
      return `@${connection.username}`
    }

    return ''
  })

  const isPaused = computed(() => !isRuleActive || destination?.isActive === false)

  const twitchName = computed(() => {
    const channel = draft.value?.twitchChannel

    return channel?.displayName || channel?.login || channel?.broadcasterId
  })

  const confirmLabel = computed(() => {
    if (isPaused.value) {
      return 'Save channel'
    }

    return currentChannel.value ? 'Change channel' : 'Enable notification'
  })

  const statusMessages = {
    waiting: 'Choose a channel in Telegram, then return to this draft.',
    choosing: 'Choose a channel in Telegram, then return to this draft.',
    awaiting_confirmation: 'Confirm where your announcement will go.',
    confirmed: 'Channel saved.',
    cancelled: 'Channel selection cancelled. Your message is saved.',
    expired: 'This Telegram link has expired. Your message is saved.',
    failed: 'Could not complete the channel selection. Your message is saved.'
  }

  const statusText = computed(() => status.value ? statusMessages[status.value] : '')

  watch(status, async (currentStatus) => {
    if (currentStatus === 'confirmed') {
      emit('confirmed')
    }

    const ownedFocus = destinationSection.value?.contains(document.activeElement)

    if (ownedFocus) {
      await nextTick()

      if (document.activeElement === document.body) {
        destinationHeading.value?.focus()
      }
    }
  })

  function onMessageInput(event: Event) {
    if (event.target instanceof HTMLTextAreaElement) {
      updateMessage(event.target.value)
    }
  }

  async function openTelegram() {
    // Open during the click, while the browser still grants popup activation.
    const tab = window.open('about:blank', '_blank')

    if (tab) {
      tab.opener = null
    }

    const saved = await runAction('start')

    if (saved?.startUrl) {
      tab?.location.replace(saved.startUrl)
    } else {
      tab?.close()
    }
  }

  function openQr() {
    showQr.value = true

    void runAction('start')
  }
</script>

<style module>
  .component,
  .messageField,
  .destination,
  .channelPair {
    display: grid;
    gap: var(--ui-spacing-md);
    min-width: 0;
  }

  .component {
    gap: var(--ui-spacing-xl);
    padding: var(--ui-spacing-xl);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-card);
    background-color: var(--ui-color-surface);
    box-shadow: var(--ui-shadow-panel);

    @media (width < 640px) {
      padding: var(--ui-spacing-lg);
    }
  }

  .messageField label {
    font-size: var(--ui-font-size-small);
    font-weight: 700;
  }

  .messageBox {
    display: grid;
    gap: var(--ui-spacing-xs);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-control);
    padding: var(--ui-spacing-md);

    &[data-saved="true"] {
      background-color: var(--ui-color-subtle);
    }

    &:focus-within {
      outline: var(--ui-focus-outline);
      outline-offset: 3px;
    }

    textarea {
      width: 100%;
      min-height: 4rem;
      resize: vertical;
      border: none;
      outline: none;
      background: transparent;
      color: inherit;
      font: inherit;
    }
  }

  .counter,
  .messageField small {
    color: var(--ui-color-muted);
    font-size: var(--ui-font-size-meta);
  }

  .destination {
    justify-items: start;
    overflow-wrap: anywhere;
    border-top: 1px solid var(--ui-color-subtle);
    padding-top: var(--ui-spacing-lg);

    h2 {
      margin: 0;
      font: 800 1.5rem/1.2 var(--ui-font-display);
    }

    p {
      margin: 0;
    }

    p[role="alert"] {
      color: var(--ui-color-danger);
    }
  }

  .channelPair {
    width: 100%;
    border-radius: var(--ui-radius-control);
    padding: var(--ui-spacing-md);
    background-color: var(--ui-color-subtle);
  }

  .desktop {
    display: none;

    @media (width >= 768px) {
      display: block;
    }

    summary {
      cursor: pointer;
    }

    img {
      display: block;
      margin-top: var(--ui-spacing-sm);
    }
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--ui-spacing-md);
  }

  .handoff {
    display: grid;
    width: 100%;
    gap: var(--ui-spacing-lg);

    @media (width >= 768px) {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
    }
  }
</style>
