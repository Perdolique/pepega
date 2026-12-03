import {
  announcementDraftIdSchema,
  announcementEditorPath,
  parseAnnouncementDraftId
} from '@pepega/telegram/announcement-draft'

import { queryOptions, useQuery, useQueryClient } from '@tanstack/vue-query'
import { useEventListener } from '@vueuse/core'
import { useRoute, useRouter } from '#imports'
import { $fetch, FetchError } from 'ofetch'
import * as v from 'valibot'
import { computed, onMounted, ref, watch } from 'vue'
import type { TelegramDraft } from '#shared/models/telegram-drafts'
import { limits } from '~~/constants'
import { useUserStore } from '~/stores/user'
import { captureQueryUser, isCurrentQueryUser } from '~/utils/query-client'

const savedInput = v.object({
  message: v.pipe(v.string(), v.maxLength(limits.notificationMessageLength)),
  pendingId: v.nullable(announcementDraftIdSchema),
  saved: v.optional(v.boolean())
})

interface DraftQueryIdentity {
  userId: string | null;
  draftId: string | null;
}

type DraftKey = readonly ['telegram-draft', DraftQueryIdentity]
type DraftAction = 'start' | 'cancel' | 'restart' | 'confirm' | 'edit'

export function isLiveTelegramDraft(draft: TelegramDraft | undefined) {
  return draft?.status === 'waiting' || draft?.status === 'choosing' ||
    draft?.status === 'awaiting_confirmation'
}

function draftApi(draftId: string) {
  return `/api/notifications/drafts/${draftId}/telegram`
}

interface DraftOptions {
  notificationId: () => number | undefined;
  initialise: () => Promise<number>;
  savedMessage: () => string;
}

interface DraftRequest {
  action: DraftAction;
  previous?: TelegramDraft;
  ruleId?: number;
  activate: boolean;
}

export function useTelegramDraft({ notificationId, initialise, savedMessage }: DraftOptions) {
  const route = useRoute()
  const router = useRouter()
  const queryClient = useQueryClient()
  const user = useUserStore()
  const userContext = captureQueryUser(queryClient, user.userId)
  const message = ref(savedMessage())
  const isInputSaved = ref(false)
  const pendingId = ref<string | null>(null)
  const ready = ref(false)
  const hasLocalInput = ref(false)
  const busy = ref<DraftAction | null>(null)
  const actionError = ref('')
  const routeDraftId = computed(() => parseAnnouncementDraftId(route.query.draftId))
  const invalidDraftId = computed(() => route.query.draftId !== undefined && !routeDraftId.value)
  const draftId = computed(() => routeDraftId.value ?? pendingId.value)

  const draftKey = computed<DraftKey>(() => ['telegram-draft', {
    userId: userContext.userId,
    draftId: draftId.value
  }])

  const { data: draft, error, isFetching, refetch } = useQuery(computed(() => queryOptions<TelegramDraft, Error, TelegramDraft, DraftKey>({
    queryKey: draftKey.value,
    enabled: ready.value && Boolean(draftId.value) && !invalidDraftId.value && !busy.value,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => isLiveTelegramDraft(query.state.data) ? 5_000 : false,

    queryFn({ queryKey, signal }) {
      const { draftId: id } = queryKey[1]

      if (!id) {
        throw new Error('Missing announcement draft ID')
      }

      return $fetch<TelegramDraft>(draftApi(id), { signal })
    }
  })))

  const readStatus = computed(() => error.value instanceof FetchError ? error.value.statusCode : undefined)
  const unavailable = computed(() => invalidDraftId.value || (readStatus.value === 404 && Boolean(routeDraftId.value)))

  const canStart = computed(() => ready.value && !routeDraftId.value && !invalidDraftId.value && !draft.value &&
    (!pendingId.value || readStatus.value === 404 || busy.value === 'start'))

  const displayMessage = computed(() => draft.value?.message ?? message.value)

  function storageKey(id: number | undefined) {
    return `announcement-input:${userContext.userId}:${id ?? 'new'}`
  }

  onMounted(() => {
    try {
      const saved = sessionStorage.getItem(storageKey(notificationId())) ?? sessionStorage.getItem(storageKey(undefined))

      if (saved && !routeDraftId.value) {
        const input: unknown = JSON.parse(saved)
        const parsed = v.safeParse(savedInput, input)

        if (parsed.success) {
          message.value = parsed.output.message
          pendingId.value = parsed.output.pendingId
          isInputSaved.value = parsed.output.saved ?? Boolean(parsed.output.pendingId)
          hasLocalInput.value = true
        }
      }
    } catch {
      // Storage may be disabled or contain an older format.
    }

    ready.value = true
  })

  watch(savedMessage, (text) => {
    if (!hasLocalInput.value && !pendingId.value) {
      message.value = text
    }
  })

  function refresh() {
    if (draftId.value && !invalidDraftId.value && !busy.value && !isFetching.value) {
      void refetch()
    }
  }

  useEventListener('focus', refresh)

  function persistInput(id = notificationId()) {
    try {
      const input = JSON.stringify({
        message: message.value,
        pendingId: pendingId.value,
        saved: isInputSaved.value
      })

      sessionStorage.setItem(storageKey(id), input)

      if (id !== undefined) {
        sessionStorage.removeItem(storageKey(undefined))
      }
    } catch {
      // Keep the text available in this tab when storage is disabled.
    }
  }

  function updateMessage(text: string) {
    message.value = text
    hasLocalInput.value = true

    persistInput()
  }

  function saveInput(text: string) {
    isInputSaved.value = true

    updateMessage(text)
  }

  function resetLinkedInput(text: string) {
    message.value = text
    hasLocalInput.value = false
    isInputSaved.value = false

    try {
      sessionStorage.removeItem(storageKey(notificationId()))
    } catch {
      // The linked message is saved on the server.
    }
  }

  async function openSavedDraft(value: TelegramDraft) {
    if (!isCurrentQueryUser(queryClient, userContext, user.userId) || draftId.value !== value.draftId) {
      return
    }

    await router.replace({
      path: announcementEditorPath,
      query: { draftId: value.draftId }
    })

    if (routeDraftId.value === value.draftId && pendingId.value === value.draftId) {
      pendingId.value = null

      try {
        sessionStorage.removeItem(storageKey(value.notificationId))
      } catch {
        // The saved draft can still be opened from its URL.
      }
    }
  }

  async function editMessage(text: string) {
    pendingId.value = null
    actionError.value = ''
    isInputSaved.value = false

    updateMessage(text)
    await router.replace({ path: announcementEditorPath })
  }

  function actionCompleted(action: DraftAction, previous: TelegramDraft | undefined, latest: TelegramDraft) {
    switch (action) {
      case 'start': {
        return true
      }
      case 'edit': {
        return !isLiveTelegramDraft(latest) && latest.status !== 'failed'
      }
      case 'cancel': {
        return !isLiveTelegramDraft(latest)
      }
      case 'restart': {
        return latest.attemptId !== previous?.attemptId
      }
      case 'confirm': {
        return latest.status === 'confirmed'
      }
    }
  }

  async function finishAction(action: DraftAction, value: TelegramDraft) {
    if (action === 'edit') {
      await editMessage(value.message)
    } else if (action === 'start') {
      await openSavedDraft(value)
    }

    return value
  }

  async function recoverAction(action: DraftAction, previous: TelegramDraft | undefined, isCurrentDraft: () => boolean) {
    const result = await refetch()

    if (!isCurrentDraft()) {
      return
    }

    if (result.isSuccess && actionCompleted(action, previous, result.data)) {
      return finishAction(action, result.data)
    }

    actionError.value = 'Could not complete the Telegram action. Please try again.'

    return
  }

  function requestAction(url: string, { action, previous, ruleId, activate }: DraftRequest) {
    if (!previous) {
      return $fetch<TelegramDraft>(url, {
        method: 'PUT',

        body: {
          notificationId: ruleId,
          message: message.value
        }
      })
    }

    const path = action === 'edit' ? 'cancel' : action

    const body = action === 'confirm'
      ? {
        attemptId: previous.attemptId,
        candidateId: previous.candidate?.id,
        ...(activate ? { isActive: true } : {})
      }
      : { attemptId: previous.attemptId }

    return $fetch<TelegramDraft>(`${url}/${path}`, {
      method: 'POST',
      body
    })
  }

  function isCurrentEditor() {
    return isCurrentQueryUser(queryClient, userContext, user.userId) && route.path === announcementEditorPath
  }

  async function prepareRule() {
    try {
      const ruleId = notificationId() ?? await initialise()

      if (!isCurrentEditor()) {
        return
      }

      pendingId.value ??= crypto.randomUUID()

      persistInput(ruleId)

      return ruleId
    } catch (error) {
      console.error('Could not prepare an announcement rule', error)

      if (isCurrentEditor()) {
        actionError.value = 'Could not start Telegram setup. Please try again.'
      }

      return
    }
  }

  async function performAction(input: DraftRequest) {
    const id = draftId.value

    if (!id) {
      return
    }

    const key = draftKey.value
    const url = draftApi(id)
    const isCurrentDraft = () => isCurrentEditor() && draftId.value === id

    try {
      await queryClient.cancelQueries({
        queryKey: key,
        exact: true
      })

      if (!isCurrentDraft()) {
        return
      }

      const value = await requestAction(url, input)

      if (!isCurrentDraft()) {
        return
      }

      queryClient.setQueryData(key, value)

      return await finishAction(input.action, value)
    } catch (error) {
      console.error('Announcement Telegram action failed', error)

      if (isCurrentDraft()) {
        return await recoverAction(input.action, input.previous, isCurrentDraft)
      }

      return
    }
  }

  async function runAction(action: DraftAction, activate = false): Promise<TelegramDraft | undefined> {
    if (busy.value || (action === 'start' && !canStart.value)) {
      return
    }

    const previous = draft.value

    if ((action !== 'start' && !previous) || (action === 'confirm' && !previous?.candidate)) {
      return
    }

    if (action === 'edit' && previous && actionCompleted(action, previous, previous)) {
      return finishAction(action, previous)
    }

    busy.value = action
    actionError.value = ''

    try {
      let ruleId = notificationId()

      if (action === 'start') {
        ruleId = await prepareRule()

        if (!ruleId) {
          return
        }
      }

      return await performAction({
        action,
        previous,
        ruleId,
        activate
      })
    } finally {
      busy.value = null
    }
  }

  async function editDraftInput() {
    if (draft.value) {
      await runAction('edit')
    } else if (pendingId.value && canStart.value) {
      await editMessage(message.value)
    }
  }

  watch(draft, (value) => {
    if (value && !busy.value && pendingId.value === value.draftId && !routeDraftId.value) {
      void openSavedDraft(value)
    }
  })

  return {
    draft,
    pendingId,
    routeDraftId,
    unavailable,
    readStatus,
    error,
    isFetching,
    ready,
    canStart,
    busy,
    actionError,
    displayMessage,
    hasLocalInput,
    isInputSaved,
    updateMessage,
    saveInput,
    resetLinkedInput,
    editDraftInput,
    runAction,
    refresh
  }
}
