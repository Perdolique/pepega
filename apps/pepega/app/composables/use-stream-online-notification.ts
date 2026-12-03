import { getByNotificationId } from '~/composables/queries/notification/destinations'
import { getNotificationByType } from '~/composables/queries/notifications'
import { destinationKeys } from '~/composables/keys/notification/destinations'
import { notificationKeys } from '~/composables/keys/notifications'
import { useUserStore } from '~/stores/user'
import { captureQueryUser, isCurrentQueryUser } from '~/utils/query-client'

import type {
  NotificationDestinationModel,
  NotificationDestinationUpdate,
  NotificationModel
} from '#shared/models/notifications'

import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { $fetch } from 'ofetch'
import { computed } from 'vue'

const eventType = 'stream.online'

export function useStreamOnlineNotification() {
  const user = useUserStore()
  const client = useQueryClient()
  const rule = useQuery(getNotificationByType(eventType))
  const notification = rule.data

  const destinationOptions = computed(() => {
    const options = getByNotificationId(notification.value?.id ?? 0)

    return {
      ...options,
      enabled: options.enabled && Boolean(notification.value)
    }
  })

  const destinations = useQuery(destinationOptions)
  const destination = computed(() => destinations.data.value?.find(({ config }) => config.type === 'telegram'))
  const connection = computed(() => destination.value?.connection)
  const channelTitle = computed(() => connection.value?.title ?? '')
  const isActive = computed(() => Boolean(connection.value && notification.value?.isActive && destination.value?.isActive))
  const isLoaded = computed(() => notification.value === null || destinations.data.value !== undefined)
  const error = computed(() => rule.error.value ?? destinations.error.value)
  const isFetching = computed(() => rule.isFetching.value || destinations.isFetching.value)

  const { mutateAsync: updateDestination, isPending: isUpdating } = useMutation({
    mutationFn(body: NotificationDestinationUpdate) {
      return $fetch('/api/notifications/destinations', {
        method: 'PATCH',
        body
      })
    },

    async onMutate() {
      const session = captureQueryUser(client, user.userId)
      const id = notification.value?.id

      if (id) {
        await client.cancelQueries({
          queryKey: destinationKeys.byNotificationId(id),
          exact: true
        })
      }

      await client.cancelQueries({
        queryKey: notificationKeys.byEventType(eventType),
        exact: true
      })

      return session
    },

    onSuccess(_result, update, session) {
      if (!isCurrentQueryUser(client, session, user.userId)) {
        return
      }

      const flags = 'isActive' in update ? { isActive: update.isActive } : { message: update.message }
      const key = destinationKeys.byNotificationId(update.notificationId)

      client.setQueryData<NotificationDestinationModel[]>(key, (rows) =>
        rows?.map((row) => row.id === update.destinationId ? {
          ...row,
          ...flags
        } : row)
      )

      if ('isActive' in update) {
        const key = notificationKeys.byEventType(eventType)

        client.setQueryData<NotificationModel | null>(key, (item) =>
          item?.id === update.notificationId ? {
            ...item,
            isActive: update.isActive
          } : item
        )
      }
    }
  })

  function refresh() {
    void rule.refetch()

    if (notification.value) {
      void destinations.refetch()
    }
  }

  return {
    notification,
    destination,
    channelTitle,
    isActive,
    isLoaded,
    error,
    isFetching,
    isUpdating,
    updateDestination,
    refresh
  }
}
