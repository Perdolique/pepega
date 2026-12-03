BEGIN;
SET LOCAL lock_timeout = '5s';

-- Removing the foreign key column first keeps every destination row and its saved settings.
ALTER TABLE "notificationDestinations" DROP COLUMN IF EXISTS "telegramChannelId";
DROP TABLE IF EXISTS "telegramChannels";
DELETE FROM "config" WHERE "key" = 'maxTelegramChannelsPerUser';

COMMIT;
