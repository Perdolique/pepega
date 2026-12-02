<template>
  <ModalDialog
    v-model="isOpen"
    title="Verify Telegram Channel"
    focus-title
    @closed="emit('closed')"
  >
    <div :class="$style.component">
      <div>
        1. To verify your channel, please add the bot <strong>{{ runtimeConfig.public.telegramBotName }}</strong> to your channel <a :href="chatUrl" target="_blank" rel="noopener noreferrer">@{{ chatId }}</a>.
      </div>

      <div>
        2. After adding the bot, click the button below to send a verification code to the bot.
      </div>

      <SimpleButton
        :disabled="isSendCodeDisabled"
        @click="onSendCodeClick"
      >
        Send code
      </SimpleButton>

      <p v-if="sendError" role="alert" :class="$style.error">
        {{ sendError }}
      </p>
      <p v-else-if="isCodeSent" role="status" :class="$style.feedback">
        Verification code sent. Please check @{{ chatId }}.
      </p>

      <div :class="$style.verificationControls">
        <TextInput
          :model-value="code"
          :disabled="isVerificationDisabled"
          @input="onCodeUpdate"
          ref="codeInput"
          inputmode="numeric"
          pattern="[0-9]*"
          placeholder="000000"
          name="verificationCode"
          aria-label="Verification code"
          :aria-describedby="verificationError ? verificationErrorId : undefined"
          :aria-invalid="hasInvalidCode || undefined"
        />

        <SimpleButton
          :disabled="isVerifyButtonDisabled"
          @click="onVerifyClick"
        >
          Verify
        </SimpleButton>
      </div>

      <p
        v-if="verificationError"
        :id="verificationErrorId"
        :role="hasInvalidCode ? undefined : 'alert'"
        :class="$style.error"
      >
        {{ verificationError }}
      </p>
    </div>
  </ModalDialog>
</template>

<script lang="ts" setup>
  import { createLogger } from '@pepega/utils/logger'
  import { captureQueryUser, isCurrentQueryUser } from '~/utils/query-client'
  import { getTelegramVerificationFeedback } from '~/utils/telegram-verification-feedback'
  import { useUserStore } from '~/stores/user'
  import { telegramQueryKeys } from '~/composables/keys/telegram'
  import useToaster from '~/composables/use-toaster'
  import ModalDialog from '~/components/dialogs/ModalDialog.vue'
  import SimpleButton from '~/components/SimpleButton.vue'
  import TextInput from '~/components/TextInput.vue'
  import { computed, onScopeDispose, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
  import { useQueryClient } from '@tanstack/vue-query'
  import { $fetch, useRuntimeConfig } from '#imports'

  interface Props {
    channelId: number;
    chatId: string;
  }

  type Emits = (event: 'closed') => void

  const { channelId, chatId } = defineProps<Props>()
  const emit = defineEmits<Emits>()

  const isOpen = defineModel<boolean>({
    required: true
  })

  const code = ref('')
  const chatUrl = computed(() => `https://t.me/${chatId}`)
  const { addToast } = useToaster()
  const codeInput = useTemplateRef('codeInput')
  const isCodeSent = ref(false)
  const isSendingCode = ref(false)

  // Keep the Verify request locked across openings while only its own form is disabled.
  const verifyingOpening = shallowRef<number>()
  const dialogOpening = shallowRef(0)
  const sendError = ref('')
  const verificationError = ref('')
  const hasInvalidCode = ref(false)
  const verificationErrorId = useId()
  const logger = createLogger('PEPEGA')
  const queryClient = useQueryClient()
  const userStore = useUserStore()
  const runtimeConfig = useRuntimeConfig()
  const isVerifying = computed(() => verifyingOpening.value !== undefined)

  const isVerificationDisabled = computed(
    () => !isCodeSent.value || verifyingOpening.value === dialogOpening.value
  )

  const isVerifyButtonDisabled = computed(
    () => isVerificationDisabled.value || isVerifying.value || code.value.length === 0
  )

  const isSendCodeDisabled = computed(() => isCodeSent.value || isSendingCode.value)

  function isCurrentOpening(opening: number) {
    return isOpen.value && opening === dialogOpening.value
  }

  function clearVerificationError() {
    verificationError.value = ''
    hasInvalidCode.value = false
  }

  async function onSendCodeClick() {
    if (!isOpen.value || isSendCodeDisabled.value) {
      return
    }

    const userContext = captureQueryUser(queryClient, userStore.userId)
    const opening = dialogOpening.value

    isSendingCode.value = true
    sendError.value = ''

    clearVerificationError()

    try {
      await $fetch(`/api/telegram/channel/${channelId}/send-code`, {
        method: 'POST'
      })

      const isCurrentSession = isCurrentQueryUser(queryClient, userContext, userStore.userId)

      if (isCurrentSession && isCurrentOpening(opening)) {
        isCodeSent.value = true
      }
    } catch (error) {
      logger.error('Failed to send Telegram verification code', error)

      const isCurrentSession = isCurrentQueryUser(queryClient, userContext, userStore.userId)

      if (isCurrentSession && isCurrentOpening(opening)) {
        sendError.value = getTelegramVerificationFeedback(error, 'send-code').message
      }
    } finally {
      isSendingCode.value = false
    }
  }

  async function onVerifyClick() {
    if (!isOpen.value || isVerifyButtonDisabled.value) {
      return
    }

    const userContext = captureQueryUser(queryClient, userStore.userId)
    const opening = dialogOpening.value

    verifyingOpening.value = opening

    clearVerificationError()

    try {
      await $fetch(`/api/telegram/channel/${channelId}/verify`, {
        method: 'POST',

        body: {
          code: code.value
        }
      })

      const isCurrentSession = isCurrentQueryUser(queryClient, userContext, userStore.userId)

      if (!isCurrentSession) {
        return
      }

      addToast({
        message: 'Channel verified successfully! 🎉',
        title: 'Verification complete',
        duration: 5000
      })

      const queryKey = telegramQueryKeys.channels()

      void queryClient.invalidateQueries({ queryKey })

      if (isCurrentOpening(opening)) {
        isOpen.value = false
      }
    } catch (error) {
      logger.error('Failed to verify Telegram channel', error)

      const isCurrentSession = isCurrentQueryUser(queryClient, userContext, userStore.userId)

      if (!isCurrentSession || !isCurrentOpening(opening)) {
        return
      }

      const feedback = getTelegramVerificationFeedback(error, 'verify')

      if (feedback.needsNewCode) {
        isCodeSent.value = false
        code.value = ''
      }

      verificationError.value = feedback.message
      hasInvalidCode.value = feedback.isInvalidCode === true
    } finally {
      verifyingOpening.value = undefined
    }
  }

  function onCodeUpdate(event: Event) {
    if (event.target instanceof HTMLInputElement) {
      const value = event.target.value.replace(/\D/ug, '')

      event.target.value = value

      code.value = value

      if (hasInvalidCode.value) {
        clearVerificationError()
      }
    }
  }

  watch([isCodeSent, hasInvalidCode], ([isSent, isInvalid], [wasSent]) => {
    if (isOpen.value && (isInvalid || (isSent && !wasSent))) {
      codeInput.value?.focus()
    }
  }, { flush: 'post' })

  watch(isOpen, (opened) => {
    code.value = ''

    clearVerificationError()

    if (opened) {
      dialogOpening.value++
      isCodeSent.value = false
      sendError.value = ''
    }
  }, { flush: 'sync' })

  onScopeDispose(() => {
    dialogOpening.value++
  })
</script>

<style module>
  .component {
    display: grid;
    row-gap: var(--spacing-16);
  }

  .verificationControls {
    display: flex;
    gap: var(--spacing-8);
    align-items: center;
  }

  .feedback,
  .error {
    margin: 0;
  }

  .error {
    color: var(--color-alert);
  }
</style>
