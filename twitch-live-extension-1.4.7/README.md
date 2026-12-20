# 📺 Twitch Live Notifier

## 1.4.7

- Bottom audio bar no longer covers stream/channel items (list viewport shrinks) and is force-hidden on Settings.

## 1.4.6

- Background audio bar moved to the bottom (above the status bar); status toast removed.

## 1.4.5

- Below-search bar no longer covers the Channels tab (content is pushed down) and is hidden on the Settings tab.
- Global audio volume slider only appears on hover/focus, like the per-channel bar.

## 1.4.4

- Status messages now appear below the search box instead of overlaying the bottom of the popup.
- Background audio status bar below the search box: shows the playing channel, with stop button and volume slider.

## 1.4.3

- Fixed favorites (`tsn_favorites`) not being restored from export/Drive backups: import now accepts the stored object-map shape (and legacy arrays).

## 1.4.2 optimization

- Polling is coalesced (no overlapping runs) and Kick channels are fetched once per poll instead of twice.
- API failures / missing token no longer mark everyone offline or wipe notification state; Kick polling continues if Twitch fails.
- Fixed muted-notification burst, underscore logins in notification clicks, volume 0, duplicate popup listeners, stale empty stream list, and the auto-bonus toggle not saving/stopping.
- Escaped streamer-controlled titles/names/URLs in popup and shared-chat badges; privileged background messages now require an extension-page sender.
- Chat translation mutations are throttled with a cap; directory chatters cards use limited concurrency + cache; thumbnails are smaller and cache-friendly.
- Removed ~700 lines of duplicated VOD code and disabled verbose debug logging by default.
- OAuth uses a random state, real token expiry, and a 5-minute timeout; imports are validated and poll interval is clamped.

Notify you when selected Twitch streamers go live, and show live stream information in the popup.

## ✨ Features

- 🚀 Real-time notifications when your tracked streamers go live
- 🗂️ Popup overview with title, category, viewer count, and live duration
- 🔄 Background scheduler with customizable check interval (default 1 minute)
- 👥 Track and manage multiple streamers at once
- 🔐 Official Twitch OAuth flow (no manual credentials required)
- 🌍 Localization: zh-TW, zh-CN, en, ja, ko
- 💾 Settings backup (export/import JSON, Google Drive sync)

## 🚀 Install & Use

1) Open `chrome://extensions`, enable Developer mode, click “Load unpacked”, and select this folder.
2) Click the extension icon → go to the Settings tab → Authorize your Twitch account.
3) Add channels manually or enable auto-sync of your followed channels.
4) Check the Streams tab or wait for notifications to view live info.

## ⚙️ Settings

- Mute notifications, hide previews
- Check interval (minutes)
- Per-channel notification selection (in auto-sync mode)
- Backup: export/import settings, or sync to Google Drive ([setup](GOOGLE_DRIVE_SETUP.md))

## 🔒 Permissions & Privacy

- Permissions: `storage`, `notifications`, `alarms`, `identity`, `offscreen`
- Hosts: Twitch/Kick APIs, Google Drive backup, translation endpoints, and Twitch stream CDN (see `manifest.json`)
- Privacy: all settings and channel lists are stored locally. The extension only requests public data from Twitch’s official API. No personal data collection or upload.

## 🧰 Development

- Manifest V3 with background service worker
- Main files: `popup.html` / `popup.js`, `background.js`
- I18n files: `_locales/*/messages.json`
- Auth success page: `authorization-success.html` (localized at runtime)

## ❓ FAQ

- No notification? Ensure system notifications are allowed, “Mute notifications” is off, and channels are added.
- Auto-sync not working? After authorization, enable “Auto Tracking” in Settings.
- Data not refreshing? Shorten the check interval or refresh manually.

## 📄 License

MIT License
