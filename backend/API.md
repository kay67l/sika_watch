# Sika Watch API

One API for the web app and the phone app. Base path `/api/v1`. Requests and answers are JSON.
Errors: `{"error":{"code","message"}}` with a sentence that can be shown as it is.

| HTTP | code | What the app does |
|---|---|---|
| 401 | `unauthorized`, `session_expired` | Go to sign in |
| 401 | `session_locked` | Phone only: ask for the PIN, `POST /auth/unlock` |
| 401 | `invalid_login`, `invalid_code` | Show the message |
| 402 | `subscription_required` | Show the subscription screen |
| 403 | `pin_required` | Ask for the PIN, `POST /auth/pin`, send the request again |
| 403 | `invalid_code` | Wrong PIN or activation code. A wrong PIN carries `tries_left` |
| 403 | `forbidden` | Not for this role |
| 423 | `locked` | Too many wrong tries. Carries `retry_minutes` |
| 429 / 400 / 409 / 502 / 503 | `rate_limited` / `validation` / `validation` / `upstream` | Show the message |

Amounts are numbers in GHS. Days are `YYYY-MM-DD` in Ghana time. Times are ISO strings.

## Signing in

| Route | Send | Get |
|---|---|---|
| `POST /auth/activate` | `code, phone, password, pin` | `setup_token, totp_uri, totp_secret` |
| `POST /auth/activate/confirm` | `setup_token, code, client, device_name` | `recovery_codes[8], session` |
| `POST /auth/login` | `phone, password, client, device_name` | `challenge` (5 minutes) |
| `POST /auth/2fa` | `challenge, code` (6 digits, or a recovery code) | `session` |
| `POST /auth/pin` | `pin` | `pin_until`, 5 minutes |
| `POST /auth/unlock` | `pin` | the same, and opens a locked phone session |
| `POST /auth/logout` | `idle: true` if the page signed itself out | `ok`. Browser alerts stop too, unless `idle` |
| `POST /auth/change` | `password`, and `new_password` or `new_pin` | `ok`, signs out the other devices |
| `GET /auth/sessions` | | `sessions:[{id,client,device,created_at,last_seen,current}]` |
| `DELETE /auth/sessions/:id` PIN | id, or `others` | `ok` |
| `GET /activity` | | `events:[{at,event,detail,device}]` |

`session` = `{token, expires_at, idle_seconds, pin_until, user:{name,role,phone}, shop:{id,name}}`.

- `client:"mobile"` gets `token`, sent as `Authorization: Bearer`. It locks after 15 idle minutes and lasts 30 days, renewed each time the PIN is entered.
- `client:"web"` (the default) gets a `__Host-` cookie and no token. It ends after 10 idle minutes or 12 hours.
- Password: 10 characters or more. PIN: 6 digits, not a sequence. Phone: `0241234567` or `+233...`.
- 5 wrong passwords, codes or PINs in a row lock that check for 15 minutes, then 30, 60 and so on. 5 wrong PINs also end the session.

## The shop (needs a running subscription)

PIN = needs a PIN entered in the last 5 minutes. Owner only, except `/cash`.

| Route | Get |
|---|---|
| `GET /summary?day=` PIN for past days | `day, count, money_in, momo_in, cash_in, money_out, fees, cash_withdrawn, net, plan_net, vs_plan, balance (or null), lines:[{category,type:"income"/"expense",planned,actual,variance}], cash:{logged,counted (or null),missing,extra}, checks_waiting, summary, hours[24]:{in,out}, recent[6], phones:[{name, problem:"permission"/"silent", since}]`. `phones` has only phones that stopped reading MoMo texts |
| `GET /report?day=` PIN | the same without `hours` and `recent`; `summary` is the day in words |
| `GET /transactions?day=&cursor=` PIN for past days | `day, total, items:[{id,date,time,direction:"in"/"out",kind,amount,fee,party,reference,category}], cursor (or null)`, newest first, 50 a page |
| `POST /transactions/category` `{id, category}` PIN | `item`, as in `/transactions`. Money in goes only to an income category, money out only to the others. Cash sales and payments without an id can't be moved |
| `GET /budget` | `lines:[{category, type:"income"/"expense"/"transfer", planned, fixed}]`. `planned` is GHS a day. `fixed` ones can't be deleted |
| `POST /budget` `{action:"save", category, type, planned}` PIN | as `GET /budget`. Adds the category (`income` or `expense`), or changes only the amount of one that exists |
| `POST /budget` `{action:"delete", category}` PIN | as `GET /budget`. Its payments then count under Other or Other income; the rows in the Sheet keep the old name |
| `GET /cash?day=` PIN for past days | `day, logged, counted (or null), owner, people:[{name,logged}], checks:[{who,logged,counted,diff,after}], missing, extra, notes[], sales:[{id,time,item,amount,person}]`. Staff get `day, logged, sales` with only their own sales of today |
| `POST /cash` `{type:"sale", request_id, item, amount}` or `items:[{item,amount}]` | as `GET /cash` |
| `POST /cash` `{type:"count", request_id, amount, person?, day?}` owner | as `GET /cash` |
| `POST /cash` `{type:"fix", request_id, id, day, item, amount}` owner, PIN | as `GET /cash`. Only cash sales. The Sheet row keeps a note of what it was |
| `POST /cash` `{type:"remove", request_id, id, day}` owner, PIN | as `GET /cash`. The row stays in the Sheet with amount 0 |
| `GET /records?month=2026-12&format=pdf` (or `xlsx`) owner, PIN | the file itself, with its name in `content-disposition`. A month without anything: 404 `not_found` |
| `GET /payment-checks` (phone apps 1.2 and older) | `on, items:[{id,at,time,customer,amount,sender,txn_id,status:"waiting"/"owner_check",note}]` |
| `POST /payment-checks/:id/confirm` or `/reject` PIN | `message, item:{id,status}`. The customer is told |
| `POST /ask` `{text}` PIN | `text`. Can take up to 90 seconds when Claude answers |

`request_id`: a random id (8 to 64 of letters, digits, `_`, `-`). Send the same one when you try again and nothing is saved twice.

## Around it

| Route | |
|---|---|
| `GET /me` | `session` without the token, and `agents:[{id,name,status:"on"/"soon"/"off"}]`, `agreement:{needed,version,agreed_at}` |
| `GET /legal` | The privacy notice and client agreement from `web/legal.json`: `{version,draft,privacy,agreement}`, each `{title,sections:[{title,text}]}`. No sign-in needed |
| `POST /agreement` `{version,agreed:true}` | Saves that the owner agreed. While `agreement.needed` is true the app shows only the agreement. The backend does not close the other routes, so apps older than 1.4 keep working |
| `GET /subscription` (`?refresh=1` asks again now) owner | `active, connected, until, free` (true during the free days)`, blocked, price, currency, how_to_pay, whatsapp, online` |
| `POST /subscription/pay` `{months}` owner | `url` (Paystack), `amount, currency`. Only when `online` is true |
| `GET /staff`, `POST /staff` `{name,phone}` PIN, `DELETE /staff/:id` PIN | `staff[]`; `code, expires_at` to give to that person; `ok` |
| `GET /push/key`, `POST /push/subscribe` `{endpoint}`, `DELETE /push/subscribe?endpoint=` | Browser notifications |
| `GET /app/version` no sign-in | the file `web/app/version.json` |

## The phone app's background token

| Route | |
|---|---|
| `POST /devices` `{name, sms}` signed in on a phone. `sms:true` is owner only and needs the PIN | `device_token, sms`. A new call replaces the old token |
| `POST /devices/status` `{sms, permission, exempt, waiting, version_code}` device token | `ok`. Every 15 minutes and at once on a change. The owner and the admin are told once when `permission` is false, or after 3 hours of silence (26 if `exempt` is false), between 9:00 and 21:00. Signing out or `sms:false` ends the watch |
| `GET /alerts?after=` device token | `alerts:[{id,kind,title,body,at}], cursor`. Kinds: `money_in, money_out, payment_check, cash_missing, report_ready, new_login, over_budget, sms_stopped, shop_sms_stopped` (the last one is for the admin). No figures. Without `after`: the last 20 |
| `POST /sms` `{messages:[{id,from,text,received_at}]}` device token, 1 to 20 | `accepted:[id]`. Repeats are accepted and ignored. Works while unpaid, so the records have no gap |

The device token opens nothing else and dies when its session ends.

## Admin and n8n

`POST /setup {setup_key, phone, name}` makes the first admin code. `GET /admin/shops` (each shop also has `phones`, as in `/summary`); `POST /admin/shops {name, owner_name, phone}` PIN makes the shop's Google Sheet, adds it to the Shops sheet and gives `shop, existed, code, phone, name, expires_at` (sending it again never adds a second shop); `POST /admin/codes {shop_id, phone, name}` PIN; `POST /admin/shops/:id/app-only {on}` PIN; `DELETE /admin/users/:id` PIN. An admin can't open any shop's figures.
`POST /hooks/event {shop_id, kind}` with the header `x-sika-hook` is how n8n says that something happened.
