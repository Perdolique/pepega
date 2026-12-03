import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, computed, effectScope, nextTick, reactive, ref, type EffectScope } from 'vue'
import { useQuery, VueQueryPlugin } from '@tanstack/vue-query'
import { $fetch, createFetchError } from 'ofetch'
import { createAppQueryClient, watchQueryUser } from '~/utils/query-client'
import { getNotificationByType } from '../queries/notifications'
import { getByNotificationId } from '../queries/notification/destinations'
import { useInitNotifications, useDeleteNotification } from '../mutations/notifications'
import { useQueryFeedback } from '../use-query-feedback'
import { useStreamOnlineNotification } from '../use-stream-online-notification'
import { notificationKeys } from '../keys/notifications'
import { destinationKeys } from '../keys/notification/destinations'
import type { NotificationDestinationModel, NotificationModel } from '~~/shared/models/notifications'

const state = vi.hoisted<{ user: { userId: string | null }; loggerError: ReturnType<typeof vi.fn> }>(() => ({
  user: { userId: 'alice' },
  loggerError: vi.fn()
}))

// These factories provide only the external methods used by these composables.
// oxlint-disable vitest/prefer-import-in-mock
vi.mock('~/stores/user', () => ({ useUserStore: () => state.user }))
vi.mock('@pepega/utils/logger', () => ({ createLogger: () => ({ error: state.loggerError }) }))

// oxlint-enable vitest/prefer-import-in-mock
vi.mock(import('ofetch'), async (importOriginal) => {
  const actual = await importOriginal()
  const fetchDouble = vi.fn<typeof actual.$fetch>()
  const fetchWithMethods = Object.assign(fetchDouble, actual.$fetch)

  return {
    ...actual,
    $fetch: fetchWithMethods
  }
})

let queryClient: ReturnType<typeof createAppQueryClient>
let app: ReturnType<typeof createApp>
const fetchMock = vi.mocked($fetch)
let stopWatching: () => void
let scopes: EffectScope[]

const notification: NotificationModel = {
  id: 10,
  isActive: true
}

const firstDestination: NotificationDestinationModel = {
  id: 20,
  isActive: true,
  config: { type: 'telegram' },
  message: 'First announcement',

  connection: {
    type: 'confirmed',
    title: 'First Telegram channel',
    username: null,
    accessLost: false
  }
}

const secondDestination: NotificationDestinationModel = {
  id: 21,
  isActive: true,
  config: { type: 'telegram' },
  message: 'Second announcement',

  connection: {
    type: 'confirmed',
    title: 'Second Telegram channel',
    username: 'second_channel',
    accessLost: false
  }
}

function setup<T extends object>(composable: () => T) {
  const scope = effectScope()

  scopes.push(scope)

  const value = app.runWithContext(() => scope.run(composable))

  if (value === undefined) {
    throw new Error('Composable scope did not run')
  }

  return {
    value,
    scope
  }
}

function httpError(status: number, message?: string) {
  const headers = new Headers()
  const response = new Response(null, { status })
  const error = new Error('Raw API error')

  if (message !== undefined) {
    Object.assign(response, { _data: { message } })
  }

  return createFetchError({
    request: '/api/test',
    options: { headers },
    response,
    error
  })
}

describe('query cache', () => {
  beforeEach(() => {
    state.user = reactive<typeof state.user>({ userId: 'alice' })
    scopes = []
    queryClient = createAppQueryClient(false)
    app = createApp({})

    app.use(VueQueryPlugin, { queryClient })

    stopWatching = watchQueryUser(queryClient, () => state.user.userId)

    fetchMock.mockReset()
    state.loggerError.mockClear()
  })

  afterEach(() => {
    for (const scope of scopes) {
      scope.stop()
    }

    stopWatching()
    queryClient.clear()
    vi.restoreAllMocks()
  })

  it('isolates application caches and applies the browser and server defaults', () => {
    const serverClient = createAppQueryClient(true)

    queryClient.setQueryData(notificationKeys.byEventType('stream.online'), notification)

    expect(serverClient.getQueryData(notificationKeys.byEventType('stream.online'))).toBeUndefined()

    expect(queryClient.getDefaultOptions().queries).toStrictEqual({
      staleTime: 5000,
      gcTime: 300000,
      retry: false,
      networkMode: 'always',
      refetchOnMount: true,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true
    })

    expect(queryClient.getDefaultOptions().mutations).toStrictEqual({
      gcTime: 300000,
      retry: false,
      networkMode: 'always'
    })

    expect(serverClient.getDefaultOptions().queries?.gcTime).toBe(Infinity)
    expect(serverClient.getDefaultOptions().mutations?.gcTime).toBe(Infinity)

    serverClient.clear()
  })

  describe('notification queries', () => {
    it('stores a missing notification as null but preserves other HTTP errors', async () => {
      fetchMock.mockRejectedValueOnce(httpError(404))

      const missing = await queryClient.query(getNotificationByType('stream.online'))

      expect(missing).toBeNull()
      expect(queryClient.getQueryData(notificationKeys.byEventType('stream.online'))).toBeNull()

      const failure = httpError(500)

      fetchMock.mockRejectedValueOnce(failure)

      const retry = queryClient.query({
        ...getNotificationByType('stream.online'),
        staleTime: 0
      })

      await expect(retry).rejects.toBe(failure)
      expect(queryClient.getQueryData(notificationKeys.byEventType('stream.online'))).toBeNull()
      expect(state.loggerError).toHaveBeenCalledWith('Failed to load query data', failure)

      const unrelatedError = new Error('Not an HTTP fetch error')

      Object.assign(unrelatedError, { statusCode: 404 })
      fetchMock.mockRejectedValueOnce(unrelatedError)

      const unrelatedRead = queryClient.query({
        ...getNotificationByType('stream.online'),
        staleTime: 0
      })

      await expect(unrelatedRead).rejects.toBe(unrelatedError)
    })

    it('switches the destination query when its reactive notification id changes', async () => {
      fetchMock.mockResolvedValueOnce([firstDestination]).mockResolvedValueOnce([secondDestination])

      const notificationId = ref(10)

      const { value: query } = setup(() => {
        const options = computed(() => ({
          ...getByNotificationId(notificationId.value),
          enabled: true
        }))

        return useQuery(options)
      })

      await expect.poll(() => query.data.value).toStrictEqual([firstDestination])

      notificationId.value = 11

      await expect.poll(() => query.data.value).toStrictEqual([secondDestination])

      expect(queryClient.getQueryData(destinationKeys.byNotificationId(10))).toStrictEqual([firstDestination])
      expect(queryClient.getQueryData(destinationKeys.byNotificationId(11))).toStrictEqual([secondDestination])

      const [url, options] = fetchMock.mock.calls.at(-1) ?? []

      expect(url).toBe('/api/notifications/destinations')
      expect(options?.method).toBe('GET')
      expect(options?.query).toStrictEqual({ notificationId: 11 })
      expect(options?.signal).toBeInstanceOf(AbortSignal)
    })
  })

  describe('notification mutations', () => {
    it('creates a notification and replaces it with null after deletion', async () => {
      fetchMock.mockResolvedValueOnce(notification).mockResolvedValueOnce(null)

      const { value: create } = setup(useInitNotifications)
      const { value: remove } = setup(useDeleteNotification)

      await create.mutateAsync('stream.online')
      queryClient.setQueryData(destinationKeys.byNotificationId(10), [firstDestination])

      expect(queryClient.getQueryData(notificationKeys.byEventType('stream.online'))).toStrictEqual(notification)

      await remove.mutateAsync('stream.online')

      expect(queryClient.getQueryData(notificationKeys.byEventType('stream.online'))).toBeNull()
      expect(queryClient.getQueryState(destinationKeys.byNotificationId(10))).toBeUndefined()
    })

    it('cancels an old notification read before storing the deletion result', async () => {
      const read = Promise.withResolvers<NotificationModel>()

      fetchMock.mockReturnValueOnce(read.promise).mockResolvedValueOnce(null)
      queryClient.setQueryData(notificationKeys.byEventType('stream.online'), notification)

      const oldRead = queryClient.query({
        ...getNotificationByType('stream.online'),
        staleTime: 0
      })

      const { value: remove } = setup(useDeleteNotification)

      await remove.mutateAsync('stream.online')
      read.resolve(notification)

      await oldRead

      const [, options] = fetchMock.mock.calls[0] ?? []

      expect(options?.signal?.aborted).toBe(true)

      expect(queryClient.getQueryData(notificationKeys.byEventType('stream.online'))).toBeNull()
    })

    it('cancels a pending 404 read before storing a created notification', async () => {
      const read = Promise.withResolvers<NotificationModel>()
      const queryKey = notificationKeys.byEventType('stream.online')

      queryClient.setQueryData(queryKey, null)
      fetchMock.mockReturnValueOnce(read.promise).mockResolvedValueOnce(notification)

      const oldRead = queryClient.query({
        ...getNotificationByType('stream.online'),
        staleTime: 0
      })

      const { value: create } = setup(useInitNotifications)

      await create.mutateAsync('stream.online')
      read.reject(httpError(404))

      await oldRead

      const [, readOptions] = fetchMock.mock.calls[0] ?? []

      expect(readOptions?.signal?.aborted).toBe(true)
      expect(queryClient.getQueryData(queryKey)).toStrictEqual(notification)
    })

    it('keeps a recreated notification when the old deletion finishes later', async () => {
      const deletion = Promise.withResolvers<void>()

      const recreated: NotificationModel = {
        id: 11,
        isActive: true
      }

      const queryKey = notificationKeys.byEventType('stream.online')
      const oldDestinationsKey = destinationKeys.byNotificationId(10)
      const newDestinationsKey = destinationKeys.byNotificationId(11)

      queryClient.setQueryData(queryKey, notification)
      queryClient.setQueryData(oldDestinationsKey, [firstDestination])

      fetchMock.mockReturnValueOnce(deletion.promise)
        .mockRejectedValueOnce(httpError(404))
        .mockResolvedValueOnce(recreated)

      const { value: remove } = setup(useDeleteNotification)
      const { value: create } = setup(useInitNotifications)
      const pendingDeletion = remove.mutateAsync('stream.online')

      await expect.poll(() => fetchMock.mock.calls.length).toBe(1)

      await queryClient.query({
        ...getNotificationByType('stream.online'),
        staleTime: 0
      })

      expect(queryClient.getQueryData(queryKey)).toBeNull()

      await create.mutateAsync('stream.online')
      queryClient.setQueryData(newDestinationsKey, [secondDestination])
      deletion.resolve()

      await pendingDeletion

      expect(queryClient.getQueryData(queryKey)).toStrictEqual(recreated)
      expect(queryClient.getQueryState(oldDestinationsKey)).toBeUndefined()
      expect(queryClient.getQueryData(newDestinationsKey)).toStrictEqual([secondDestination])
    })

    it('keeps the message and channel in cache when pausing', async () => {
      const ruleKey = notificationKeys.byEventType('stream.online')
      const destinationKey = destinationKeys.byNotificationId(notification.id)

      queryClient.setQueryData(ruleKey, notification)
      queryClient.setQueryData(destinationKey, [firstDestination])
      fetchMock.mockResolvedValueOnce(null)

      const { value: settings } = setup(useStreamOnlineNotification)

      await settings.updateDestination({
        notificationId: notification.id,
        destinationId: firstDestination.id,
        isActive: false
      })

      expect(queryClient.getQueryData(ruleKey)).toStrictEqual({
        ...notification,
        isActive: false
      })

      expect(queryClient.getQueryData(destinationKey)).toStrictEqual([{
        ...firstDestination,
        isActive: false
      }])
    })
  })

  describe('query sessions', () => {
    it('clears query and mutation caches when the user changes', () => {
      const mutationCache = queryClient.getMutationCache()

      queryClient.setQueryData(notificationKeys.byEventType('stream.online'), notification)
      mutationCache.build(queryClient, { mutationKey: ['test'] })

      state.user.userId = null

      const queries = queryClient.getQueryCache()
      const remainingQueries = queries.getAll()
      const remainingMutations = mutationCache.getAll()

      expect(remainingQueries).toHaveLength(0)
      expect(remainingMutations).toHaveLength(0)
    })

    it('ignores a create response from a previous session of the same user', async () => {
      const response = Promise.withResolvers<NotificationModel>()

      fetchMock.mockReturnValueOnce(response.promise)

      const { value: create } = setup(useInitNotifications)
      const pending = create.mutateAsync('stream.online')

      await expect.poll(() => fetchMock.mock.calls.length).toBe(1)

      state.user.userId = null
      state.user.userId = 'alice'

      response.resolve(notification)

      await pending

      const cache = queryClient.getQueryCache()
      const remainingQueries = cache.getAll()

      expect(remainingQueries).toHaveLength(0)
    })

    it('ignores a pause response after changing to another account', async () => {
      const response = Promise.withResolvers<null>()
      const ruleKey = notificationKeys.byEventType('stream.online')
      const destinationKey = destinationKeys.byNotificationId(notification.id)

      queryClient.setQueryData(ruleKey, notification)
      queryClient.setQueryData(destinationKey, [firstDestination])
      fetchMock.mockReturnValueOnce(response.promise)

      const { value: settings } = setup(useStreamOnlineNotification)

      const pending = settings.updateDestination({
        notificationId: notification.id,
        destinationId: firstDestination.id,
        isActive: false
      })

      await expect.poll(() => fetchMock.mock.calls.length).toBe(1)

      state.user.userId = 'bob'

      queryClient.setQueryData(ruleKey, notification)
      queryClient.setQueryData(destinationKey, [secondDestination])
      response.resolve(null)

      await pending

      expect(queryClient.getQueryData(ruleKey)).toStrictEqual(notification)
      expect(queryClient.getQueryData(destinationKey)).toStrictEqual([secondDestination])
    })
  })

  describe('query feedback', () => {
    it('keeps recovery visible during retry and resets it for a new query key', async () => {
      const error = ref<Error | null>(new Error('Load failed'))
      const isFetching = ref(false)
      const queryKey = ref(['first'])

      const { value: feedback } = setup(() => useQueryFeedback({
        error,
        isFetching,
        queryKey
      }))

      error.value = null
      isFetching.value = true

      await nextTick()

      expect(feedback.hasError.value).toBe(true)

      isFetching.value = false

      await nextTick()

      expect(feedback.hasError.value).toBe(false)

      error.value = new Error('Background refresh failed')

      await nextTick()

      expect(feedback.hasError.value).toBe(true)

      error.value = null
      isFetching.value = true
      queryKey.value = ['second']

      await nextTick()

      expect(feedback.hasError.value).toBe(false)
    })
  })

})
