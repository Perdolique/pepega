# Connecting an announcement draft to Telegram

Create one UUID per draft and keep it in the editor's return URL. The draft ID can be
shared between devices. The API requires a Pepega session for the owner of the
Twitch notification. Two drafts for the same notification have independent attempts.
The bot links to `/telegram/return?draftId=…` on the website for its environment.
That page opens the protected editor with the same ID. When sign-in is needed,
the existing Twitch sign-in flow keeps the editor URL.

## Website API

All paths below start with `/api/notifications/drafts/{draftId}/telegram`.
Responses containing a draft use `Cache-Control: private, no-store`.

| Request | Behaviour |
| --- | --- |
| `PUT` with `{"notificationId":12,"message":"Going live!"}` | Save the text and start an attempt. Empty text is valid. The limit is 500 UTF-16 code units, as in the editor. Repeating the same input returns the current attempt. Different input for an existing draft returns 409. |
| `GET` | Read the saved text, Twitch channel and current attempt. Use this after a reload or after signing in on another device. |
| `POST /cancel` with `{"attemptId":"…"}` | Cancel the matching live attempt. Repeating cancellation returns its current state. |
| `POST /restart` with `{"attemptId":"…"}` | Replace the matching unconfirmed attempt and keep the saved text. The new link has a fresh five-minute deadline. |

All four operations return the current draft. An invalid input returns 400.
A missing session returns 401. A missing draft or another person's draft returns
404. A stale attempt ID or a change to a confirmed attempt returns 409. Read the
draft again after a conflict or a lost response. An existing announcement keeps
delivering to its active destination during setup.

A newly started draft has the following shape. The link contains an example value.

```json
{
  "draftId": "e64c65c5-ecf3-4f4d-b275-0f96cc9dc65d",
  "notificationId": 12,
  "message": "Going live!",
  "twitchChannel": {
    "broadcasterId": "12345",
    "login": "pepega",
    "displayName": "Pepega"
  },
  "attemptId": "1caf7fb0-b285-4051-8c85-2cac20a7ba6f",
  "expiresAt": "2026-12-02T18:05:00Z",
  "status": "waiting",
  "candidate": null,
  "startUrl": "https://t.me/pepega_app_test_bot?start=EXAMPLE"
}
```

| Status | Editor behaviour |
| --- | --- |
| `waiting` | Show the Telegram link. The desktop QR code uses the same URL. |
| `choosing` | The first private Telegram sender has claimed the attempt. The same sender can reopen the link until the deadline. |
| `awaiting_confirmation` | Show the verified candidate's title and Twitch channel together and offer confirmation before expiry. |
| `confirmed` | Show the confirmed pair. |
| `cancelled`, `expired`, `failed` | Keep the text visible and offer a fresh attempt. |

`startUrl` is null outside `waiting` and `choosing`. The deadline applies to
waiting, selection and pending confirmation. Read requests derive expiry from
the database clock, so closing the editor cannot keep an attempt alive. If a
key change prevents the server from restoring the link, the same response
includes the text and attempt ID with `failed` and a null `startUrl`. Restart
to get a new link.

The announcement's saved message and pause come from
`GET /api/notifications/destinations?notificationId=…`. A destination includes
`message`, `isActive` and `connection`. The current username setup returns a
`legacy` connection with `username`. A saved destination with no channel has
`connection: null`. The confirmed destination contract for #400 uses
`{ "type": "confirmed", "title": "Stream updates", "username": null }`.

## Bot claim and confirmation

The webhook Worker accepts `POST /telegram/webhook`. It authenticates Telegram's
secret header and handles a private `/start` from the sender. A valid link shows
the Twitch channel and offers two buttons. **Choose channel** asks Telegram to
grant posting rights. **Bot already installed** asks for a channel without
changing its permissions. Both allow channels without a public username.

The first private start message ID identifies the two buttons for that attempt.
The installation button uses the positive ID and the existing-bot button its
negative. Resolve a later choice against the bot, sender and live attempt.
A new start from the same person reopens the same pair. After a restart, the old
IDs no longer match the live attempt in Pepega. Telegram can still show the old
keyboard and grant the bot permissions before Pepega receives the selection.
A lost Telegram response can produce a second keyboard with the same IDs.
The hourly cleanup clears expired sender IDs.

### Register the webhook

Set a separate `TELEGRAM_WEBHOOK_SECRET` on each webhook Worker. Use a random
URL-safe secret (for example 32 random bytes encoded as base64url). After the
database migration and Worker deployment, run `vp run telegram:register-webhook staging`.
The command accepts `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` from the
environment or prompts with hidden input in an interactive terminal. Before
registering, it checks that the webhook Worker accepts the supplied secret.

Staging uses `@pepega_app_test_bot` on `pooque-staging.pepega.app`. At production
rollout, use the `production` argument for `@pepega_app_bot` on `pooque.pepega.app`.
Registration checks the bot identity and the final subscription to `message` and
`my_chat_member`. If another webhook is already registered, the command stops
before changing it.

### Website confirmation

The following contract is for [#400](https://github.com/Perdolique/pepega/issues/400).
After verifying the selected Telegram channel, match the current attempt, sender,
bot and deadline before saving a candidate. For example, a private channel changes
the following fields in the draft response.

```json
{
  "status": "awaiting_confirmation",
  "candidate": {
    "id": "fd7cb38a-c3a5-40f5-9933-378f75769465",
    "title": "Stream updates",
    "username": null
  },
  "startUrl": null
}
```

The planned `POST /confirm` accepts the expected `attemptId` and `candidateId`
from the signed-in owner. Resolve the numeric Telegram address from the verified
server record. Commit the destination and the `confirmed` state together.
A retry for the same confirmed pair returns that result. A superseded pair
returns 409. Only this website action can apply the change to delivery.

## Running the integration check

Create an empty database named `pepega_telegram_integration` in the
[local PostgreSQL setup](../common/database/docker-compose.yml).
The migration uses the WebSocket proxy on port 5433. The tests use the HTTP
proxy on port 4444. With the default local ports and credentials, run these
commands from the repository root.

```sh
export PEPEGA_TELEGRAM_TEST_DATABASE_URL=postgres://pepega:pepega@db.localtest.me:5432/pepega_telegram_integration
export PEPEGA_TELEGRAM_TEST_NEON_ENDPOINT=http://127.0.0.1:4444/sql
DATABASE_URL="$PEPEGA_TELEGRAM_TEST_DATABASE_URL" LOCAL_DATABASE=1 vp run @pepega/database#db:migrate
vp run test:integration:telegram
```

The check uses real sessions, HTTP handlers and database writes. It removes its
own fixtures when it finishes.
