# Sika Watch phone app

The Android app for shop owners and staff. It replaces the Telegram bot as the way to see and manage the shop.

- `app/` the screens (plain HTML, CSS and JavaScript, bundled inside the app)
- `android/` the Android shell: keeps the sign-in token, calls the backend, reads MoMo SMS, updates the app
- `backend.txt` the backend's address, for example `https://example.workers.dev/api/v1`. While it is empty, only the sample shop works.
- `app/config.js` the "Built by" credit, the version, and what's new

## How it protects the shop

| If someone... | Then |
|---|---|
| takes over the owner's Telegram or WhatsApp | They get nothing. The app does not use either. Turn the Telegram bot off for a shop once its owner uses the app. |
| knows the password | They still need the code from the authenticator app. |
| picks up the unlocked phone | The app locks after 2 minutes away or 10 idle minutes, and past days, reports, questions and confirmations need the PIN. |
| steals the phone | Five wrong PINs end the session. The owner can sign it out from another device. |
| copies the app's files | The token is encrypted with a key held in the phone's secure hardware. |
| tampers with an update | It is refused unless its fingerprint matches and it carries our signature. |

The page never sees the token. Screenshots and the recent-apps preview are blocked. Backups are off.

## MoMo SMS

Off until the owner turns it on in Settings, on the phone that holds the business SIM. A text is kept only if it comes from a
network name (MTN MoMo, Telecel Cash, AT Money), not a phone number, **and** reads like a payment. Codes, PIN notices, adverts and
personal messages are dropped on the phone. The app asks only for new messages, never for the inbox. Rules: `MomoFilter.java`.
A text from the wallet that is about money but worded in a new way is held on the phone, and the owner is asked if it is a payment. When that
happens, add the text (names and numbers replaced) to `tests/FilterTest.java` and to the parser's tests, then adjust `MomoFilter`.

Kept messages wait, encrypted, until the backend confirms it has them. Turn the old SMS forwarder off on that phone, or payments arrive twice.

## Build

`KEYSTORE=… KEYPASS_FILE=… sh build.sh` makes `dist/sika-watch-<version>.apk`. The top of `build.sh` lists what it needs. No Android Studio.

**The signing key is not in this repository.** Every version must be signed with the same key, or phones refuse the update. Losing it means every customer has to reinstall.

## Release a new version

1. In `app/config.js` raise `versionCode` by 1 and set `version`.
2. Build, run the tests, and put the APK where the backend serves it.
3. Give the APK to the owner to test. **Do nothing more until they say to release it.**
4. Update the backend's version file: `version_code`, `version_name`, `apk_url`, `sha256` (printed by the build), `notes`, and `whats_new`.

Phones look every 6 hours, download by themselves and install while the app is closed. Android 12 and later may ask once for permission to
install updates. Older phones ask each time.

## Add an agent

1. Add an entry to `AGENTS` in `app/app.js`: an id, an icon and its tabs.
2. Release a version with a `whats_new` item for it. People see the pop-up once, after updating.
3. Turn the agent on for a shop in the backend. It then appears under the shop's name, at the top of the screen.

## Tests

- `node tests/test-app.js` the screens, against a pretend backend (`app/demo.js`)
- `node tests/test-backend.js ../backend` the same screens against the real backend code (run `npm ci` in `backend/` first)
- `sh tests/filter.sh` the MoMo-only filter
- `sh tests/android/run.sh` the Android code, on Android 8 and 16 (Robolectric; needs Maven)
