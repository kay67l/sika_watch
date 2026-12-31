# Sika Watch web app and backend

One Cloudflare Worker serves both: the web app in [`../web`](../web) and the API in [`API.md`](API.md), which the phone app also uses.
The shop's records stay in its Google Sheet. n8n reads and writes them; this Worker only decides who may ask.

## How it protects a shop

| If someone... | Then |
|---|---|
| takes over the owner's Telegram or WhatsApp | They get no figures. Once an owner sets up the app, the Telegram bot stops showing that shop's figures and points to the app. |
| knows the password | They still need the code from the authenticator app. |
| finds the page left open | It signs out after 10 minutes untouched. Past days, reports, questions, confirming payments and staff changes ask for the PIN. |
| guesses | 5 wrong passwords, codes or PINs lock that check for 15 minutes, then 30, then 60. |
| copies the database | Passwords, PINs and codes are hashed with a key that is not in the database. Authenticator secrets are encrypted. |
| works for Sika Watch | The admin can set shops up. It can't open a shop's figures here. |

Staff can only log cash sales and see their own sales of the day.

## Set up

You need a Cloudflare account (the one that runs the subscription service) and Node 22 or newer.

1. `npm install`, then `npx wrangler login`.
2. `npx wrangler d1 create sika-watch`. Paste the `database_id` into `wrangler.jsonc`.
3. `npm run migrate` (also before each deploy that comes with a new file in `migrations/`)
4. `node scripts/keys.mjs` prints five new secrets. Save each with `npx wrangler secret put NAME`. Keep `MASTER_KEY` somewhere safe: without it nobody can sign in.
5. `npm run deploy`. It prints the address of the web app. Then add the variable `N8N_URL`, the address of n8n, in the Cloudflare dashboard under the Worker's **Settings** > **Variables and Secrets**. Later deploys keep it.
6. n8n: import the newest shared workflow and make two **Header Auth** credentials.
   - `Sika Watch app key`: header `x-sika-key`, value `N8N_KEY`. Used by the webhook **App request**.
   - `Sika Watch app hook`: header `x-sika-hook`, value `HOOK_KEY`. Used by the node that tells the app something happened.
   - In **Load shops** set `APP_URL` to the address from step 5. Add a column `App only` to the Shops sheet.
7. Subscriptions manager app: add a product with the id `sika-watch`, its monthly price and 0 free days, and how to pay. Until it exists, every shop is treated as open.
8. Open the web app's address with `#setup` at the end and use `SETUP_KEY` to make the admin account. This works once.
9. As the admin, press **Add shop**, and give the code you get to its owner. Mark the shop as paid in the Subscriptions manager app.

## Change things

- **"Built by" credit:** `web/config.js`.
- **A new version:** edit, then `npm run deploy`. It stamps the files, and browsers notice within 30 minutes and update themselves.
- **"What's new" pop-up:** add to `whats_new` in `web/app/version.json` (web and phone), or to `whatsNew` in `web/config.js` (web only). Each entry has `version_code`, `title` and `body`. Raise `version_code` each time.
- **A new agent:** add it to `AGENTS` in `web/app.js` and in `src/shop.js`.
- **Someone lost their phone:** make a new setup code for the same number. It resets the password, PIN and authenticator and signs out every device. Check who is asking first.
- **Free time for a shop:** mark it paid in the Subscriptions manager app.

## Try it on your computer

Put the five secrets and `N8N_URL` in `.dev.vars` (ignored by git), run `npx wrangler d1 migrations apply sika-watch --local`, then `npx wrangler dev`.
`npm test` runs the API tests.

## Good to know

- Cloudflare's free plan allows 10 ms of processor time per request. Checking a password is slow on purpose and can go over it. If sign-ins fail with error 1102, the Workers Paid plan fixes it.
- Alerts say only that something happened. No amounts or names leave the server.
- The QR code is drawn by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). Fonts are Outfit and DM Sans (OFL).
