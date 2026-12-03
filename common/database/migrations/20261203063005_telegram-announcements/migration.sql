-- The deploy workflow retires username storage only after both services deploy.
CREATE TABLE "announcementDeliveries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "announcementDeliveries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"streamerId" integer NOT NULL,
	"destinationId" integer,
	"streamId" varchar NOT NULL,
	"telegramChatId" bigint,
	"message" text,
	"status" varchar NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"nextAttemptAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"claimedAt" timestamp with time zone,
	"telegramMessageId" bigint,
	"confirmedAt" timestamp with time zone,
	CONSTRAINT "announcementDeliveries_streamerId_streamId_unique" UNIQUE("streamerId","streamId")
);
--> statement-breakpoint
ALTER TABLE "notificationDestinations" ADD COLUMN "telegramChatId" bigint;--> statement-breakpoint
ALTER TABLE "notificationDestinations" ADD COLUMN "telegramChannelTitle" varchar;--> statement-breakpoint
ALTER TABLE "notificationDestinations" ADD COLUMN "telegramChannelUsername" varchar;--> statement-breakpoint
ALTER TABLE "notificationDestinations" ADD COLUMN "telegramAccessLost" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "announcementDeliveries_streamerId_id_index" ON "announcementDeliveries" ("streamerId","id");--> statement-breakpoint
CREATE INDEX "announcementDeliveries_nextAttemptAt_index" ON "announcementDeliveries" ("nextAttemptAt") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "announcementDeliveries_claimedAt_index" ON "announcementDeliveries" ("claimedAt") WHERE "status" = 'sending';--> statement-breakpoint
ALTER TABLE "announcementDeliveries" ADD CONSTRAINT "announcementDeliveries_streamerId_streamers_id_fkey" FOREIGN KEY ("streamerId") REFERENCES "streamers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "announcementDeliveries" ADD CONSTRAINT "announcementDeliveries_xOXDXu0XzVBg_fkey" FOREIGN KEY ("destinationId") REFERENCES "notificationDestinations"("id") ON DELETE SET NULL;
