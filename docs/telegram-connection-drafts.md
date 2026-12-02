# Connecting an announcement draft to Telegram

Create one UUID per draft and keep it in the editor's return URL. The draft ID can be
shared between devices. The API requires a Pepega session for the owner of the
Twitch notification. Two drafts for the same notification have independent attempts.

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

## Bot claim and confirmation

The private webhook in [#398](https://github.com/Perdolique/pepega/issues/398)
must authenticate the update before calling
`claimTelegramAttempt(db, { token, senderId, botName })`. Supply the numeric
sender ID as a decimal string and the configured bot name including its leading
`@`. A successful claim returns `draftId`, `attemptId` and `twitchChannel`.
An expired link, a superseded attempt, another sender or another bot returns
`null`. Keep the start payload and the full link out of logs and analytics.

Cancelling or replacing an attempt clears its sender ID. The hourly Worker
schedule clears the IDs of expired attempts and retains their draft text and
status. The expiry check in the update protects a concurrent restart.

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
