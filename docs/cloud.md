# Set up MyDay cloud accounts and alerts

MyDay works locally without an account. Browser storage belongs to one browser profile and website origin. Keep backups before switching hosts or clearing site data. For a shared device, use separate operating system or browser profiles. Local offline caches remain on disk after signing out.

## 1. Create a Supabase project

1. Create a new project in [Supabase](https://supabase.com/dashboard). Save its database password in a password manager. Find the project reference in the dashboard URL.
2. In the project folder, run the following commands. Replace `YOUR_PROJECT_REF` with the reference and accept the CLI sign-in prompt.

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

   Review the project and migration list before confirming. This installs account data, private attachments, device subscriptions, delivery receipts, scheduled jobs and the AI quota. The dispatcher waits for Vault configuration. See [Supabase migrations](https://supabase.com/docs/guides/deployment/managing-environments).
3. In **Authentication → URL Configuration**, set the site URL to the exact deployed app URL, including its trailing slash. For this repository, the standard Pages URL is `https://dhruvsharma-123.github.io/MyDay/`. Add it and `http://localhost:5173/` to the redirect allowlist. Add your exact Vercel production URL if used.
4. Enable email/password authentication. Keep email confirmation enabled. Use the same browser for signup and confirmation because the browser stores a PKCE verifier. Configure a production SMTP provider before opening registration to the public.
5. For Google login, create a Web application OAuth client in Google Cloud. Enter the Supabase callback URL displayed by the Google provider in Supabase Auth, typically `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`. Paste the client ID and secret into the Supabase provider settings and enable the provider. Follow [Supabase’s Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## 2. Connect the frontend

Copy `.env.example` to `.env.local`. Copy the project URL and **publishable** or legacy **anon** key from the Supabase Connect dialog into `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Restart Vite. Set the same public build variables on the hosting service and rebuild. The VAPID public key comes from the next section.

All `VITE_` values are public. Keep service-role keys, secret keys, Google secrets, private signing keys and provider tokens out of Git and frontend settings. Supabase [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) and [Storage policies](https://supabase.com/docs/guides/storage/security/access-control) protect cloud data. Review existing policies if using a shared Supabase project.

Each task and profile is synchronized separately using its most recent edit time. Keep device clocks accurate. A deletion leaves a tombstone so an older offline copy cannot revive it. Attachments use an account-scoped private bucket with a 25 MiB per-file limit. Open a cloud attachment once while online to cache it locally. Concurrent edits to the same task or profile use the newest version. Sync before changing devices.

## 3. Configure Web Push

1. Generate a unique signing key pair locally and store it securely. The second command prints a separate random secret for the scheduled job. Run these privately.

   ```sh
   npx web-push generate-vapid-keys
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. Add the public signing key as `VITE_VAPID_PUBLIC_KEY` in the frontend environment. Rebuild and deploy. In Supabase **Edge Functions → Secrets**, add the following four values.

   | Secret | Value |
   | --- | --- |
   | `VAPID_PUBLIC_KEY` | Same public signing key |
   | `VAPID_PRIVATE_KEY` | Private half of the signing key pair |
   | `VAPID_SUBJECT` | A monitored contact such as `mailto:admin@example.com` |
   | `CRON_SECRET` | The 64-character random value from the second command |

3. Deploy the scheduled function from the project folder.

   ```sh
   npx supabase functions deploy send-reminders
   ```

   The checked-in configuration disables the gateway JWT check for this function. The handler accepts POST only and requires the dedicated secret in the `x-myday-cron` header. Supabase supplies its own server-side project credentials.
4. In Supabase **Vault**, add two secrets named `myday_url` (project URL, e.g. `https://YOUR_PROJECT_REF.supabase.co`) and `myday_cron_secret` (same value as `CRON_SECRET`). The [cron job](https://supabase.com/docs/guides/functions/schedule-functions) now checks every minute. Restrict administrative access to Vault and the `pg_net` request queue.
5. Install or reload the production build over HTTPS and sign in. Enable notifications on each device. If a synced profile already has them enabled, cycle the switch on the new device to register it. A browser prompt needs a direct tap. Allow it and use the test notification.

The optional document AI endpoint is configured separately in [Import setup](import.md). The scheduled function never receives attachments, notes or uploaded documents.

## 4. Install and check delivery

- **iPhone and iPad** — Use iOS or iPadOS 16.4 or newer. In Safari, open the deployed site, tap **Share → Add to Home Screen** and confirm. Open the installed icon, then allow notifications inside MyDay. Check **Settings → Notifications → MyDay** and Focus settings if alerts are hidden. See [WebKit Home Screen push support](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
- **Android** — Open the deployed site in Chrome. Use **Install app** or **Add to Home screen** in the browser menu, then open MyDay. Allow notifications in MyDay and in Android’s app settings. Check [Chrome site permissions](https://support.google.com/chrome/answer/3220216?co=GENIE.Platform%3DAndroid&hl=en).
- **Desktop** — Allow the site’s notification permission and operating system notifications. The production service worker handles push when supported.

For a full test, create a task due 13 minutes from now with a 10-minute alert. Wait for sync, close the app and check the device three minutes later. Allow an extra minute for scheduling. Verify a second signed-in browser receives the task and an unrelated account cannot see it. A local test notification alone checks browser permission and display.

For diagnosis, inspect **Edge Functions → send-reminders → Logs**, **Cron** job history, and your own rows in `myday_devices` and `myday_deliveries` through the admin console. Avoid publishing endpoint URLs, keys or logs containing private data. The dispatcher supports standard Chrome, Firefox, Apple and Windows push hosts, uses encrypted payloads, retries within a five-minute window, and retires subscriptions rejected with HTTP 404 or 410. After rotating VAPID keys, disable and re-enable notifications on every device.

### Timing and costs

- Without configured push, reminders require MyDay to stay open. Tabs can be suspended. Foreground sounds depend on a user interaction and browser audio support. Background sound and the actual delivery time depend on device policies, connectivity and the push provider.
- Scheduled times use the IANA timezone in the profile. All-day tasks are due at 23:59. Overdue alerts fire one minute after the deadline. Snoozes use an absolute time. The morning summary shows pending items scheduled today. The evening summary includes prior and undated pending work.
- Recurring schedules keep missed work at the original date. Each new occurrence appears on its day or sooner when an advance reminder is due. Completing the latest item schedules the next one immediately. Deleting the latest occurrence or turning off its repeat rule stops future reminders. The app and dispatcher identify each occurrence by series and date so a missed item can stay open without suppressing the next alert. After a long absence or historical import, MyDay creates missing items for the last 30 calendar days and preserves all existing items.
- Lock screens can show task titles. Review notification preview settings on shared devices.
- A minute-by-minute job invokes the function up to 44,640 times in a 31-day month. Monitor Supabase compute, function, storage, database and transfer allowances. Free projects may pause. Production email, hosting, optional AI and larger workloads can incur charges. Keep limits and spending alerts enabled.

## Local verification

Run `npm test` for deterministic reminder scheduling tests. With Deno installed, these optional tests create an in-memory PostgreSQL instance with simulated Supabase roles and exercise real VAPID encryption against local mock responses. They do not need project credentials or send any push.

```sh
deno check --no-config --node-modules-dir=none --no-lock supabase/functions/send-reminders/index.ts supabase/tests/dispatch.ts supabase/tests/rls.ts
deno run --no-config --node-modules-dir=none --no-lock --allow-env --allow-read supabase/tests/rls.ts
deno run --no-config --node-modules-dir=none --no-lock --allow-env supabase/tests/dispatch.ts
```

The push test intentionally simulates a rejected host, HTTP 503 and HTTP 410, which produce warning logs. The final line reports the checks that passed.
