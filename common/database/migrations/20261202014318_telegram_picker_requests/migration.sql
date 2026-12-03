ALTER TABLE "telegramConnectionDrafts" ADD COLUMN "pickerMessageId" integer;--> statement-breakpoint
ALTER TABLE "telegramConnectionDrafts" ADD COLUMN "lastSentUpdateId" bigint;--> statement-breakpoint
ALTER TABLE "telegramConnectionDrafts" ADD CONSTRAINT "telegramConnectionDrafts_botName_senderId_pickerMessageId_unique" UNIQUE("botName","senderId","pickerMessageId");