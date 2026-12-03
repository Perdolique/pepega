import { useUserStore } from '~/stores/user'
import { defineNuxtRouteMiddleware } from '#imports'

export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server && to.meta.skipUserBootstrap !== true) {
    const userStore = useUserStore()

    if (userStore.hasData === false) {
      await userStore.fetchUser()
    }
  }
})
