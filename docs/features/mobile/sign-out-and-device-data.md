# Sign-out and data on the phone (mobile)

Paths are relative to `apps/mobile/src`. This page describes what the mobile app keeps on a phone or tablet, and what it clears, keeps or sends to the server when you sign in, sign out, or your sign-in ends on its own. Account sessions on the server are described in [sessions-and-devices.md](../platform/sessions-and-devices.md).

## What the app keeps on the device

- **Secure storage** (iOS Keychain, Android Keystore): the sign-in record (server address, tokens, account id, server id and certificate fingerprint), the "known device" token, the saved pairing server address, the appearance choice, the changelog marker and, only while a sign-out is waiting to reach the server, a copy of the token that ended (see "Signing out without a connection").
- **Per device** (kept across sign-outs, never tied to an account): appearance, reader and offline settings, the tablet layout, recently used server addresses, a random device id, a "known device" token for the last server signed in to (it lets this device sign in while an account is temporarily locked; signing in to another server replaces it), and the update and changelog markers.
- **Per account** (cleared as described below): recent searches, Discover provider and source choices, profile data kept for offline viewing (name, email, reading history, stats, activity), the in-app notification list, the dismissed "downloads failed" banner, notification settings, the cached profile photo, and data held in memory.
- **Profile photo:** if you have no photo on the server, the app asks Gravatar for one using a hash of your email address (never the address itself) and keeps the result as a file on the device.
- **Downloads:** kept per server and account, each with its own folder and list (see "Switching accounts"). A server that sends its stable id is recognised at every address it is reached by (LAN, tailnet, https), so downloads follow the server; an older server is recognised by its address, and its downloads move to the id once it sends one. Moves happen at the next sign-in or launch, only for folders of the same account and server; a title present in both places keeps the finished copy (or, with two unfinished copies, the bigger one), and anything that could not move is retried at the next sign-in or launch; such a leftover of your own is never listed as another account's.

## Signing in

Signing in, to any account or server, first forgets the previous account's per-account data (the profile photo files are removed at sign-out). Notification settings are the one exception: when you sign in again to the same server, the notification opt-in is held until the account is known, then kept for the same account and dropped for any other (and the device's push token is deleted).

## Signing out yourself

Settings > Sign out:

- **On the device, at once:** the tokens are removed; this account's reading progress that was queued offline is discarded; the audiobook player stops and its mini player clears; the per-account data, including the profile photo, is removed; notification settings are removed and, if notifications were on, the device's push token is deleted (best effort, without waiting).
- **On the server, if the device can reach it:** this device's token and refresh token are deleted, and if notifications were on, this device's notification registration is removed on the server and, when the cloud link is on and no other account holds the same token, on the bookkeeprr cloud relay (best effort, at most 5 seconds). Other devices and browser sessions are untouched. The device never waits for this.

## When the sign-in ends on its own

A sign-in can expire, be refused renewal, or reach the 7-day limit for single sign-on accounts. The server is not called, since the token no longer works. The device clears the same per-account data and photo and stops the player, with two differences:

- Reading progress queued offline for that account on that server (at any of its addresses, when both sides know its id) is kept, and is only ever sent for the same account. Progress queued before the account was known is dropped; entries queued before the server's id was known are stamped with it once the app learns it.
- Notification settings and the push token are kept, so the same account gets notifications again after signing back in. Until then the server may still send that account's notifications to the device. Signing in to another account or server drops them.

## Signing out without a connection

If the device is offline, the server does not answer, or it answers with an error (a server error, a timeout, too many requests, or a proxy's error page), sign-out still completes on the device. The app stores the ended token and the push token in secure storage and sends the sign-out when the device is back online or at the next launch. Only a success, or an answer that the token is already invalid, ends it. It is sent again at the next launch and whenever the device comes back online (after any wait the server asked for), for up to 30 days; at most 5 sign-outs wait, and a sixth drops the oldest unsent. It only ever affects the token that ended, never a newer sign-in, and only removes this account's own push registration. If the device registers the same push token again for the same account on the same server before the sign-out is sent, the queued sign-out no longer removes it; a sign-out for another account or server still removes its own registration. Until it is sent, the old token still works on the server.

## Sign out everywhere and deleting an account

The server ends every session itself and removes every push registration of the account (on the server and, best effort, on the cloud relay), so the device does not repeat the call; it clears itself the same way as an explicit sign-out. A device that stays signed in (the one that changed the password) registers for notifications again right after the change. When deleting an account, the Delete account sheet offers to remove that account's downloads from the device (on by default); they are removed only after the server has deleted the account, so a refused deletion removes nothing. The choice is hidden when there is nothing to remove, it covers all of the account's folders for that server, and a message says when some downloads could not be removed.

## Switching accounts

Sign out, then sign in. Downloads are kept per server and account: a different account or server never lists or opens them, and they stay on the device for their owner's return. While signed out, or while the new account is still being identified, no downloads are shown or started. Settings > Downloads shows the space used by other accounts' downloads on the device, with a Remove action; the row stays hidden until the current account is known and its older folders have been moved, and also when the other accounts' folders hold no downloads. Remove deletes those folders. Signing out does not delete downloads; remove them in Settings > Downloads before handing a device over for good.

## Notifications on the server

A push token belongs to one account at a time: when a device registers its token for an account, the server removes that token from every other account. While notifications are on, the app registers its token at each new sign-in and whenever the token changes (registering the new one and removing the old one), and again at launch or on a return to the foreground once its last registration is more than an hour old. Register and unregister calls give up after 15 seconds.

## How it works

- Per-account local data: `state/userLocalData.ts` (`clearUserLocalData`); in-memory and player reset: `state/sessionReset.ts`.
- Sign-in and sign-out flow: `auth/AuthContext.tsx`; the server call and the queue of waiting sign-outs: `auth/server-logout.ts`.
- Push registration: `push/` (`PushService`); the server routes are `POST /api/mobile/auth/logout` (optional `device_token`), `POST /api/mobile/push/register` and `DELETE /api/mobile/push/register/{deviceToken}`.
- Downloads ownership: `state/downloadsOwner.ts` and `state/readerDownloadsStore.ts`; the other-accounts storage row: `features/downloads/OtherAccountsDownloads.tsx`.

## Related

- [sessions-and-devices.md](../platform/sessions-and-devices.md)
- [notifications.md](../platform/notifications.md)
- [tablet-mode.md](tablet-mode.md), [phone-landscape.md](phone-landscape.md), [foldable.md](foldable.md)
