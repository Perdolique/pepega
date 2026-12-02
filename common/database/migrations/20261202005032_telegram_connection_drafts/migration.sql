CREATE TABLE "telegramConnectionDrafts" (
	"id" uuid PRIMARY KEY,
	"userId" uuid NOT NULL,
	"notificationId" integer NOT NULL,
	"message" text NOT NULL,
	"attemptId" uuid NOT NULL UNIQUE,
	"botName" varchar NOT NULL,
	"tokenHash" varchar NOT NULL UNIQUE,
	"encryptedToken" varchar NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"status" varchar DEFAULT 'waiting' NOT NULL,
	"senderId" varchar,
	"candidate" jsonb
);
--> statement-breakpoint
CREATE INDEX "telegramConnectionDrafts_notificationId_index" ON "telegramConnectionDrafts" ("notificationId");--> statement-breakpoint
CREATE INDEX "telegramConnectionDrafts_userId_index" ON "telegramConnectionDrafts" ("userId");--> statement-breakpoint
CREATE INDEX "telegramConnectionDrafts_expiresAt_index" ON "telegramConnectionDrafts" ("expiresAt") WHERE "senderId" is not null;--> statement-breakpoint
ALTER TABLE "telegramConnectionDrafts" ADD CONSTRAINT "telegramConnectionDrafts_userId_users_id_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "telegramConnectionDrafts" ADD CONSTRAINT "telegramConnectionDrafts_notificationId_notifications_id_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;