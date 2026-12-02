<template>
  <BaseCard :class="$style.component">
    <h3 ref="recoveryTarget" tabindex="-1">
      Telegram channels
    </h3>

    <QueryErrorState
      v-if="hasError"
      message="Could not load Telegram channels. Please try again."
      :is-retrying="isFetching"
      :is-blocking="!hasLoadedChannels"
      :restore-focus="restoreQueryFocus"
      @retry="refetch()"
    />

    <div
      v-if="isInitialLoading"
      :class="$style.loading"
    >
      Loading...
    </div>

    <div v-else-if="noChannels">
      No channels added yet.
    </div>

    <div
      v-else
      :class="$style.channels"
    >
      <ChannelChip
        v-for="channel in channels"
        :key="channel.id"
        :channel="channel"
        :active-channel-id="activeChannelId"
        :is-deleting-channel="isDeletingChannel"
        @request-delete="showDeleteDialog(channel, $event)"
        @restore-focus="focusAfterDialog"
        @toggle="onChipToggle"
      />
    </div>

    <SimpleButton
      @click="openAddDialog"
      :disabled="isAddingChannel"
    >
      <template v-if="isAddingChannel">
        Adding channel...
      </template>

      <template v-else>
        Add new channel
      </template>
    </SimpleButton>

    <InputDialog
      header-text="Add Telegram channel"
      placeholder="perdTV"
      add-button-text="Add channel"
      :minlength="5"
      :maxlength="32"
      v-model="isAddOpen"
      @submit="addChannel"
      @closed="restoreAddFocus"
    />

    <ConfirmationDialog
      v-model="isDeleteOpen"
      header-text="Delete Telegram Channel"
      confirm-button-text="Delete"
      @confirm="confirmDelete"
      @closed="restoreDeleteFocus"
    >
      Are you sure you want to delete the channel "{{ channelToDelete?.chatId }}"? This action cannot be undone.
    </ConfirmationDialog>
  </BaseCard>
</template>

<script lang="ts" setup>
  import { getTelegramChannels } from '~/composables/queries/telegram/channels'
  import { useAddTelegramChannel } from '~/composables/mutations/telegram/add-channel'
  import { useDeleteTelegramChannel } from '~/composables/mutations/telegram/delete-channel'
  import BaseCard from '~/components/BaseCard.vue'
  import SimpleButton from '~/components/SimpleButton.vue'
  import ConfirmationDialog from '~/components/dialogs/ConfirmationDialog.vue'
  import InputDialog from '~/components/dialogs/InputDialog.vue'
  import ChannelChip from './telegram/ChannelChip.vue'
  import { computed, ref, shallowRef, useTemplateRef } from 'vue'
  import { useQuery } from '@tanstack/vue-query'
  import { useQueryFeedback } from '~/composables/use-query-feedback'
  import QueryErrorState from '~/components/QueryErrorState.vue'
  import type { TelegramChannelModel } from '~~/shared/models/telegram-channels'

  const isAddOpen = ref(false)
  const recoveryTarget = useTemplateRef('recoveryTarget')
  const queryOptions = getTelegramChannels()
  const { data: channels, error, isPending, isFetching, refetch } = useQuery(queryOptions)

  const { hasError } = useQueryFeedback({
    error,
    isFetching,
    queryKey: queryOptions.queryKey
  })

  const isInitialLoading = computed(() => isPending.value && !hasError.value)
  const hasLoadedChannels = computed(() => channels.value !== undefined)
  const { mutate: addChannel, isPending: isAddingChannel } = useAddTelegramChannel()
  const { mutate: deleteChannel, isPending: isDeletingChannel } = useDeleteTelegramChannel()
  const activeChannelId = ref<number | null>(null)
  const isDeleteOpen = ref(false)
  const channelToDelete = shallowRef<TelegramChannelModel>()
  const addTrigger = shallowRef<HTMLButtonElement | null>(null)
  const deleteTrigger = shallowRef<HTMLButtonElement | null>(null)

  const noChannels = computed(
    () => channels.value?.length === 0
  )

  function openAddDialog(event: MouseEvent) {
    const trigger = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null

    addTrigger.value = trigger
    isAddOpen.value = true
  }

  function showDeleteDialog(channel: TelegramChannelModel, trigger: HTMLButtonElement | null) {
    channelToDelete.value = channel
    deleteTrigger.value = trigger
    isDeleteOpen.value = true
  }

  function confirmDelete() {
    if (channelToDelete.value) {
      // The optimistic update removes the chip, possibly before the dialog has finished closing.
      deleteTrigger.value = null

      deleteChannel(channelToDelete.value.id)
    }
  }

  function focusAfterDialog(trigger: HTMLButtonElement | null) {
    const target = trigger?.isConnected && !trigger.disabled ? trigger : recoveryTarget.value

    target?.focus({ preventScroll: true })
  }

  function restoreDeleteFocus() {
    focusAfterDialog(deleteTrigger.value)

    channelToDelete.value = undefined
    deleteTrigger.value = null
  }

  function restoreAddFocus() {
    focusAfterDialog(addTrigger.value)

    addTrigger.value = null
  }

  function restoreQueryFocus() {
    recoveryTarget.value?.focus()
  }

  function onChipToggle(channelId: number | null) {
    activeChannelId.value = channelId
  }
</script>

<style module>
  .component {
    display: grid;
    row-gap: var(--spacing-16);
    justify-content: start;
  }

  .channels {
    display: flex;
    flex-wrap: wrap;
    gap: var(--spacing-8);
  }

  .loading {
    opacity: 0.6;
  }
</style>
