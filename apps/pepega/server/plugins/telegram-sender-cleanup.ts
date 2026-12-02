import { defineNitroPlugin } from 'nitropack/runtime'
import { createDatabase } from '~~/server/utils/database'
import { clearExpiredTelegramSenders } from '~~/server/utils/telegram-drafts'

// oxlint-disable-next-line import/no-default-export -- Nitro loads the default export.
export default defineNitroPlugin((app) => {
  app.hooks.hook('cloudflare:scheduled', async ({ controller }: { controller: { cron: string } }) => {
    if (controller.cron === '0 * * * *') {
      const db = createDatabase()

      await clearExpiredTelegramSenders(db)
    }
  })
})
