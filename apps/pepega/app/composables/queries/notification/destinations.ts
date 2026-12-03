import { destinationKeys } from '~/composables/keys/notification/destinations'
import type { NotificationDestinationModel } from '~~/shared/models/notifications'
import { queryOptions } from '@tanstack/vue-query'
import { $fetch } from 'ofetch'

export function getByNotificationId(notificationId: number) {
  return queryOptions<NotificationDestinationModel[], Error, NotificationDestinationModel[], ReturnType<typeof destinationKeys.byNotificationId>>({
    queryKey: destinationKeys.byNotificationId(notificationId),
    enabled: import.meta.client,

    refetchInterval: (query) => {
      const activeDelivery = query.state.data?.some(({ lastDelivery }) =>
        lastDelivery?.status === 'pending' || lastDelivery?.status === 'sending'
      )

      return activeDelivery ? 10_000 : false
    },

    queryFn({ signal }) {
      return $fetch<NotificationDestinationModel[]>('/api/notifications/destinations', {
        method: 'GET',
        signal,

        query: {
          notificationId
        }
      })
    }
  })
}
