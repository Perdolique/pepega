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

    <p v-else-if="isRestoring && !hasReadError" role="status">Loading your saved draft…</p>

    <template v-else>
      <div v-if="showRuleSwitch" :class="$style.switchRow">
        <strong>Notifications</strong>
        <NotificationSwitch :active="isActive" :busy="isUpdating" @change="changeRule" />
      </div>
      <p v-else-if="showSetupStatus" :class="$style.setupStatus">
        {{ showDestination ? 'Notifications are off' : 'No notification set up yet' }}
      </p>
      <p v-if="settingsError" :class="$style.error" role="alert">{{ settingsError }}</p>

      <div :class="$style.messageField">
        <template v-if="isEditingMessage">
          <label :for="messageId">Notification message</label>
          <div :class="$style.messageBox">
            <textarea
              :id="messageId"
              ref="messageField"
              :value="displayMessage"
              :placeholder="defaultAnnouncementMessage"
              :maxlength="limits.notificationMessageLength"
              :readonly="isUpdating"
              @input="onMessageInput"
            ></textarea>
            <span :class="$style.counter">{{ displayMessage.length }} / {{ limits.notificationMessageLength }}</span>
          </div>
          <small v-if="!displayMessage">A blank message uses the default shown above.</small>
          <ActionControl :busy="isUpdating" @click="saveMessage">Save message</ActionControl>
        </template>

        <template v-else>
          <strong :class="$style.fieldLabel">Notification message</strong>
          <p :class="$style.savedMessage">{{ visibleMessage }}</p>
          <button v-if="canEdit" :class="$style.textAction" type="button" @click="editMessage">
            Edit message
          </button>
        </template>
      </div>

      <section
        v-if="showDestination"
        ref="destinationSection"
        :class="$style.destination"
        :aria-labelledby="destinationId"
      >
        <h2 :id="destinationId" ref="destinationHeading" tabindex="-1">{{ destinationHeadingText }}</h2>

        <p v-if="channelTitle && !showCurrentChannel" :class="$style.instructions">
          Current channel · {{ channelTitle }}
        </p>
        <p v-if="statusText" :id="instructionsId" :class="$style.instructions" role="status">{{ statusText }}</p>

        <template v-if="hasReadError || actionError">
          <p :class="$style.error" role="alert">{{ actionError || 'Could not load the Telegram status.' }}</p>
          <ActionControl
            v-if="hasReadError"
            variant="secondary"
            :busy="isFetching || Boolean(busy)"
            @click="refresh"
          >
            Check status
          </ActionControl>
        </template>

        <template v-if="showCurrentChannel">
          <div :class="$style.channelPair">
            <p v-if="twitchChannel"><strong>Twitch</strong> · {{ twitchChannel }}</p>
            <p><strong>Telegram</strong> · {{ channelTitle }}</p>
          </div>
          <ActionControl variant="secondary" :busy="isEditingMessage" @click="changeChannel">
            {{ destination?.connection?.accessLost ? 'Reconnect channel' : 'Change channel' }}
          </ActionControl>
        </template>

        <template v-else-if="showOpenTelegram">
          <p v-if="!statusText" :class="$style.instructions">Choose where to send the announcement in the Telegram bot.</p>
          <ActionControl variant="telegram" :busy="telegramBusy" @click="openTelegram">
            <template #icon><TelegramIcon /></template>
            Open Telegram
          </ActionControl>
          <button
            :class="$style.desktopAction"
            type="button"
            :aria-disabled="telegramBusy"
            @click="openQr"
          >
            Scan with your phone
          </button>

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

        <template v-if="candidate">
          <div :class="$style.channelPair">
            <p><strong>Twitch</strong> · {{ draftTwitchName }}</p>
            <p><strong>Telegram</strong> · {{ candidate.title }}</p>
          </div>
          <div v-if="isFirstSetup" :class="$style.switchRow">
            <strong>Notifications</strong>
            <NotificationSwitch
              :active="false"
              :busy="telegramBusy"
              :description-id="instructionsId"
              @change="runAction('confirm', true)"
            />
          </div>
          <ActionControl v-else :busy="telegramBusy" @click="runAction('confirm')">Save channel</ActionControl>
          <button :class="$style.textAction" type="button" :disabled="Boolean(busy)" @click="runAction('cancel')">
            Cancel
          </button>
        </template>

        <ActionControl
          v-if="canCancel && !startUrl && !candidate"
          variant="secondary"
          :busy="Boolean(busy)"
          @click="runAction('cancel')"
        >
          Cancel
        </ActionControl>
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
  import NotificationSwitch from '~/components/ui/NotificationSwitch.vue'
  import TelegramIcon from '~/components/ui/TelegramIcon.vue'
  import { isLiveTelegramDraft, useTelegramDraft } from '~/composables/use-telegram-draft'

  interface Props {
    notificationId?: number;
    destination?: NotificationDestinationModel;
    channelTitle: string;
    twitchChannel: string;
    isActive: boolean;
    isUpdating: boolean;
    ruleLoaded: boolean;
    initialise: () => Promise<number>;
    saveLinkedMessage: (message: string) => Promise<void>;
    toggleLinkedRule: (active: boolean) => Promise<void>;
  }

  interface Emits {
    confirmed: [];
  }

  const {
    notificationId, destination, channelTitle, initialise, isUpdating, ruleLoaded, saveLinkedMessage, toggleLinkedRule
  } = defineProps<Props>()

  const emit = defineEmits<Emits>()
  const route = useRoute()
  const messageId = useId()
  const destinationId = useId()
  const instructionsId = useId()
  const messageField = useTemplateRef('messageField')
  const destinationSection = useTemplateRef('destinationSection')
  const destinationHeading = useTemplateRef('destinationHeading')
  const showQr = ref(false)
  const isEditingSavedMessage = ref(false)
  const isChangingChannel = ref(false)
  const settingsError = ref('')

  const {
    draft, pendingId, routeDraftId, unavailable, readStatus, error, isFetching, ready,
    canStart, busy, actionError, displayMessage, hasLocalInput, isInputSaved, updateMessage, saveInput, resetLinkedInput,
    editDraftInput, runAction, refresh
  } = useTelegramDraft({
    notificationId: () => notificationId,
    initialise,
    savedMessage: () => destination?.message || defaultAnnouncementMessage
  })

  const status = computed(() => draft.value?.status)
  const candidate = computed(() => status.value === 'awaiting_confirmation' ? draft.value?.candidate : null)
  const canCancel = computed(() => isLiveTelegramDraft(draft.value))
  const canRetry = computed(() => status.value === 'cancelled' || status.value === 'expired' || status.value === 'failed')
  const isRestoring = computed(() => !ready.value || Boolean(routeDraftId.value && !draft.value))
  const hasReadError = computed(() => Boolean(error.value) && !(readStatus.value === 404 && canStart.value))
  const hasDraft = computed(() => Boolean(routeDraftId.value || pendingId.value))
  const hasUnfinishedInput = computed(() => !isInputSaved.value && (!destination || Boolean(channelTitle && hasLocalInput.value)))
  const isEditingMessage = computed(() => !hasDraft.value && (isEditingSavedMessage.value || hasUnfinishedInput.value))
  const visibleMessage = computed(() => displayMessage.value || defaultAnnouncementMessage)
  const showDestination = computed(() => hasDraft.value || (!isEditingMessage.value && (isInputSaved.value || Boolean(destination))))
  const showCurrentChannel = computed(() => Boolean(channelTitle) && !canCancel.value && !canRetry.value && !isChangingChannel.value)
  const showRuleSwitch = computed(() => Boolean(channelTitle) && !canCancel.value)
  const showSetupStatus = computed(() => !channelTitle && !candidate.value)
  const canEdit = computed(() => (showCurrentChannel.value || canRetry.value || canStart.value) && !busy.value && !isUpdating)
  const showOpenTelegram = computed(() => (canStart.value || canRetry.value) && !isEditingMessage.value)
  const telegramBusy = computed(() => Boolean(busy.value) || !ruleLoaded)
  const startUrl = computed(() => canCancel.value ? draft.value?.startUrl : null)
  const isFirstSetup = computed(() => !destination)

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

  const draftTwitchName = computed(() => {
    const channel = draft.value?.twitchChannel

    return channel?.displayName || channel?.login || channel?.broadcasterId
  })

  const destinationHeadings = {
    waiting: 'Waiting for Telegram',
    choosing: 'Waiting for Telegram',
    awaiting_confirmation: 'Confirm your channels',
    confirmed: 'Telegram channel',
    cancelled: 'Telegram channel',
    expired: 'Telegram link expired',
    failed: 'Telegram setup did not finish'
  }

  const statusMessages = {
    waiting: 'Choose a channel in Telegram, then return to this page.',
    choosing: 'Choose a channel in Telegram, then return to this page.',
    confirmed: 'Channel saved.',
    expired: 'Your message is saved. Get a fresh link to choose a channel.',
    cancelled: 'Channel selection cancelled. Your message is saved.',
    failed: 'Your message is saved. Open Telegram to try again.'
  }

  const destinationHeadingText = computed(() => {
    return status.value ? destinationHeadings[status.value] : 'Telegram channel'
  })

  const statusText = computed(() => {
    if (status.value === 'awaiting_confirmation') {
      return isFirstSetup.value
        ? 'Turn on notifications to confirm this channel and post when you go live on Twitch.'
        : 'Save this channel to use it for future announcements.'
    }

    return status.value ? statusMessages[status.value] : ''
  })

  watch(status, async (currentStatus) => {
    if (currentStatus === 'confirmed') {
      isChangingChannel.value = false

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

  async function saveMessage() {
    settingsError.value = ''

    const text = visibleMessage.value
    const ownedFocus = document.activeElement?.closest('section') === messageField.value?.closest('section')

    try {
      if (channelTitle) {
        await saveLinkedMessage(text)
        resetLinkedInput(text)
      } else {
        saveInput(text)
      }
    } catch (error) {
      console.error('Could not save an announcement message', error)

      settingsError.value = 'Could not save your message. Please try again.'

      return
    }

    isEditingSavedMessage.value = false

    if (ownedFocus) {
      await nextTick()
      destinationHeading.value?.focus()
    }
  }

  async function editMessage() {
    if (hasDraft.value) {
      await editDraftInput()

      if (hasDraft.value) {
        return
      }
    }

    isEditingSavedMessage.value = true
    settingsError.value = ''

    await nextTick()
    messageField.value?.focus()
  }

  async function changeChannel() {
    if (draft.value) {
      await editDraftInput()
      saveInput(visibleMessage.value)
    }

    isChangingChannel.value = true

    await nextTick()
    destinationHeading.value?.focus()
  }

  function startTelegram() {
    return runAction(canRetry.value ? 'restart' : 'start')
  }

  async function openTelegram() {
    // Open during the click, while the browser still grants popup activation.
    const tab = window.open('about:blank', '_blank')

    if (tab) {
      tab.opener = null
    }

    const saved = await startTelegram()

    if (saved?.startUrl) {
      tab?.location.replace(saved.startUrl)
    } else {
      tab?.close()
    }
  }

  function openQr() {
    if (telegramBusy.value) {
      return
    }

    showQr.value = true

    void startTelegram()
  }

  async function changeRule(active: boolean) {
    settingsError.value = ''

    try {
      await toggleLinkedRule(active)
    } catch (error) {
      console.error('Could not change announcement delivery', error)

      settingsError.value = 'Could not update notifications. Please try again.'
    }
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

    p {
      margin: 0;
    }

    @media (width < 640px) {
      padding: var(--ui-spacing-lg);
    }
  }

  .switchRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-spacing-sm);
    width: 100%;
  }

  .setupStatus,
  .fieldLabel,
  .messageField label {
    font-size: var(--ui-font-size-small);
    font-weight: 700;
  }

  .setupStatus,
  .instructions {
    color: var(--ui-color-muted);
  }

  .messageField {
    justify-items: start;
  }

  .messageBox,
  .savedMessage {
    width: 100%;
    padding: var(--ui-spacing-md);
    border: var(--ui-outline);
    border-radius: var(--ui-radius-control);
  }

  .savedMessage {
    background-color: var(--ui-color-subtle);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .messageBox {
    display: grid;
    gap: var(--ui-spacing-xs);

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
  }

  .channelPair {
    width: 100%;
    border-radius: var(--ui-radius-control);
    padding: var(--ui-spacing-md);
    background-color: var(--ui-color-subtle);
  }

  .error {
    color: var(--ui-color-danger);
  }

  .textAction,
  .desktopAction {
    min-height: var(--ui-control-min);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-color-muted);
    font: 700 var(--ui-font-size-small)/1.4 var(--ui-font-body);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;

    &:focus-visible {
      outline: var(--ui-focus-outline);
      outline-offset: 3px;
    }
  }

  .desktop,
  .desktopAction {
    display: none;

    @media (width >= 768px) {
      display: block;
    }
  }

  .desktop {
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
