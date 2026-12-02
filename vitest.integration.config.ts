// oxlint-disable import/no-default-export
import { defineConfig } from 'vitest/config'
import unitConfig from './vitest.config.ts'

export default defineConfig({
  ...unitConfig,

  test: {
    include: ['apps/pepega/server/__tests__/integration/telegram-drafts.test.ts']
  }
})
