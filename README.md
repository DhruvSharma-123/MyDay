# MyDay

[Open MyDay](https://dhruvsharma-123.github.io/MyDay/) · [Schedule imports](docs/import.md) · [Cloud and notifications](docs/cloud.md) · [Deployment workflow](.github/workflows/pages.yml)

MyDay is a personal planner for tasks, deadlines, recurring schedules and focus sessions. Start with a blank day. Add a task, paste a message, or turn a photo of a timetable into an editable schedule. The first visit downloads the app and its English OCR model. Your browser can then reopen it offline.

## Start using MyDay

1. Open **Profile** and save a display name. Choose automatic, light or dark appearance.
2. Select **Add task**. Try “Submit maths assignment next Friday at 5 PM”. Accept the suggested date and check the title, priority, deadline and reminders before saving. For multiple items, choose **Import schedule** and review every row.
3. Tap a task to edit it, or its circle to finish. On touchscreens, swipe right to complete or left to delete. Deletion requires confirmation. **Pending** includes unscheduled work. Items remain overdue with their original deadlines until you finish or explicitly reschedule them.
4. In **Calendar**, switch between month, week and day. Drag an event onto a new day or hour on desktop. On a phone, tap to edit or use the reschedule button in **Pending**. A recurring series projects future dates and creates individual tasks when due. Ending the repeat rule on the latest occurrence stops the series.
5. **Daily progress** measures completed tasks due today divided by all tasks due today. The completed card covers all dates. **Insights** uses actual completion dates for counts, streaks and category charts. **Up next** favors overdue tasks, imminent deadlines and then today’s higher-priority work.
6. Use the timer for focus and short or long breaks. A long break follows every fourth focus session. The timer survives refreshes. Keep the browser open for its completion alert, or use the Android app for screen-off alarms.
7. The floating **ChatGPT** link opens the official HTTPS URL in a new tab. Your device may route it to the official app. The link includes no task data. **Copy Pending Tasks** copies just titles, deadlines and priorities. You decide whether and where to paste.

## Install and enable notifications

### Update an existing Android app

Open **Profile → Updates → Update now**. MyDay checks GitHub when you tap, downloads a newer release if available and verifies it. If prompted, tap **Continue**, review Android's install permission and return to MyDay. Confirm **Update** in the system installer. Your tasks stay in place.

If you have version 1.0.0 or 1.0.1, [download the latest APK](https://github.com/DhruvSharma-123/MyDay/releases/latest/download/MyDay.apk) once to get this button. Install over your existing app. [How Android updates work](docs/android.md#on-your-phone)

### Android alarms with the screen off

1. In the old MyDay browser app, choose **Profile → Back up**. Keep this JSON file private. The two apps have separate storage.
2. [Download MyDay Alarm for Android](https://github.com/DhruvSharma-123/MyDay/releases/latest/download/MyDay.apk) from this repository. Open the APK and follow Android's installation prompts.
3. In **MyDay Alarm**, tap the bell. Use **Allow notifications** and **Allow alarms & reminders**. Return to MyDay and check for **Exact alarms allowed**.
4. Use **Profile → Restore** to import your backup. Restore replaces the Android app's current data. Check that your tasks and attachments are present before removing your old copy.
5. Open the bell again. Enable **30-second alarm**, choose **Power pulse**, **Siren**, **Repeating bell** or **Phone alarm sound**, then tap **Test alarm**. The three-second test uses the phone's alarm volume. Use **Reminder notification sound** to change the separate sound for ordinary alerts.
6. Save a timed task two minutes ahead with **30-second alarm at task time** on. Check **Next scheduled alert** under the bell. Return to the Home screen and lock the phone. The notification has **Stop** and **Snooze 5 min** actions. Turn on **Advance reminders and summaries** separately if desired.

The APK runs offline without an account or server. Keep permissions enabled, check Do Not Disturb, and reopen after a force-stop or time zone change. [Android build, troubleshooting and verification](docs/android.md)

### Browser and home screen app

Timed tasks and focus timers use a **30-second alarm** while MyDay is running. Tap the **bell → Alarm sound** to change the tone and **Test alarm** for a three-second sample. Use your phone’s media volume. The alarm has **Stop** and task snooze controls for 5, 10 or 30 minutes. Switch it off in the bell panel or on a specific timed task. All-day tasks have no siren. The alarm works independently of browser notification permission. Enable notifications for a system banner as well.

Keep MyDay visible and the screen awake for the best chance of on-time sound. After reopening the app, tap anywhere to allow audio. Chrome can [suspend background timers](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) and [require interaction before sound](https://developer.chrome.com/blog/autoplay). The custom siren cannot run after closing the app. Web Push uses system notification sounds.

- **iPhone or iPad** — Open the HTTPS site in Safari. Tap **Share → Add to Home Screen → Add**, then open the new icon. Home Screen Web Push requires iOS or iPadOS 16.4 or newer. [WebKit instructions](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- **Android** — Open in Chrome. Use **⋮ → Add to Home screen → Install** or **Install app**. If blocked, review the site’s permissions and Android’s app notifications. [Chrome notification settings](https://support.google.com/chrome/answer/3220216?hl=en&co=GENIE.Platform%3DAndroid)
- Tap the **bell → Enable notifications → Allow → Send test**. Select an in-app sound and set summary times. Set advance alerts inside each task. All-day items are due at 11:59 PM. Check device Focus / Do Not Disturb and notification previews.

**Local alerts require an open, running app.** Background tabs may be suspended. With the [Supabase backend](docs/cloud.md) configured, sign in and enable push separately on each device. The scheduled function sends encrypted Web Push even when the app is closed on supported systems. Background alert sounds follow system settings. Delivery depends on browser, permissions, network and power management.

## Run locally

Install [Node.js 24 LTS](https://nodejs.org/) and [Git](https://git-scm.com/). In a terminal run the commands below. If you already have the project folder, open it in a terminal and start at `npm ci`.

```sh
git clone https://github.com/DhruvSharma-123/MyDay.git
cd MyDay
npm ci
npm run dev
```

Open the local URL printed by Vite. No configuration is needed for device-only use. In Windows PowerShell, use `npm.cmd` if script execution is restricted. Use the production preview to test installation, offline caching and service workers.

```sh
npm test
npm run build
npm run preview
```

For browser tests, install Google Chrome, run the build, then run `npm run test:e2e`. In CI, install Playwright’s Chromium browser with `npx playwright install --with-deps chromium`. The suite runs against a temporary local preview with isolated browser profiles. It checks persistence, recurring tasks, attachments, editing, search, imports, backup recovery, offline reload, a real browser notification request, snoozing, focus and mobile layouts. See [cloud verification](docs/cloud.md#local-verification) for the Deno, PostgreSQL policy and encrypted push tests.

## What requires configuration?

| Feature | Setup |
| --- | --- |
| Tasks, categories, calendar, statistics, focus, offline storage, local imports, exports and ChatGPT link | No account or paid API key |
| Email sign-in, private attachments and cross-device sync | [Create Supabase project, run migrations, configure public frontend values](docs/cloud.md) |
| Google login | Enable Google in Supabase Auth with the OAuth client and redirect URL |
| Android offline alarms | Install MyDay Alarm and allow notifications and exact alarms. No cloud account required |
| Closed-browser reminders and summaries | Register VAPID keys, deploy `send-reminders`, set Vault secrets, sign in, then enable notifications on each device |
| Optional AI for handwriting and difficult layouts | [Configure the vision provider and deploy the consent-gated function](docs/import.md#optional-ai-for-handwriting-and-difficult-schedules) |

For local cloud development, copy `.env.example` to `.env.local` and fill the public values only. Frontend values beginning with `VITE_` are bundled into JavaScript. Keep service credentials, VAPID private keys, OAuth secrets, cron credentials and AI keys in the appropriate server or provider secret stores. Never commit private documents, credentials or backups.

## Backups and privacy

- Local mode uses IndexedDB in this browser profile. Browser data can be cleared or evicted. **Profile → Back up** downloads a full, unencrypted JSON backup with attachments. Save it privately. **Restore** validates the file, asks for confirmation and replaces the current account’s data. Back up first.
- Device-only and signed-in workspaces are separate. To migrate, back up locally, sign in to an empty account and restore. Re-enable notifications on the new device. If signed in, restored data syncs to the cloud. Wait for sync before signing out.
- Supabase Row Level Security scopes records and private files to the authenticated user. Local caches remain on the device. Use separate OS or browser profiles on a shared computer. The public GitHub Pages site shares an origin with other projects under the same GitHub username. For sensitive production data use a dedicated trusted domain, keep browser extensions trusted and restrict who can deploy.
- **Profile** exports CSV, ICS and a printable PDF using the browser’s **Save as PDF** destination. Only a full backup includes attachment bytes. Importing a document reads it locally by default. Consenting to AI sends selected content to the configured provider. Always verify extracted dates and times, especially for handwriting and irregular tables.

## Deploy

### GitHub Pages

1. Open [repository settings for Pages](https://github.com/DhruvSharma-123/MyDay/settings/pages) and select **GitHub Actions** as the source. This project uses the existing `MyDay` repository.
2. For a cloud-enabled build, add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_VAPID_PUBLIC_KEY` in **Settings → Secrets and variables → Actions → Variables**. Leave them unset for a device-only deployment.
3. Push to `main`, or choose **Actions → Test and deploy MyDay → Run workflow**. Rebuild after changing variables. The workflow tests, type-checks, builds and uploads only `dist/`. It sets the base path to the repository name, including case, so app assets, manifest and service worker resolve under `/MyDay/`.
4. Check the [workflow status](https://github.com/DhruvSharma-123/MyDay/actions) and open the deployment URL. Follow the [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) if using your own copy.

### Vercel

In Vercel, choose **Add New → Project** and import the GitHub repository. Use the Vite preset, Node 24, build command `npm run build`, output directory `dist` and the repository root. Leave `BASE_PATH` unset. Add the same optional public variables, deploy and add the new production URL to Supabase’s allowed redirects. The included `vercel.json` sets response headers for the site and worker.

The frontend and local extraction need no paid service. Hosting, email delivery, storage, Edge Function invocations and optional vision inference are subject to provider quotas and pricing. Check usage and set spending limits before opening signup.

## Project map

| Location | Purpose |
| --- | --- |
| `src/main.tsx`, `src/tasks.ts`, `src/storage.ts` | App state, IndexedDB persistence, merging and task logic |
| `src/pages/`, `src/Dashboard.tsx`, `src/Editor.tsx` | Dashboard, calendar, task management, insights and exports |
| `src/import/` | Local extraction with Tesseract.js, PDF.js, calendar, spreadsheet and document parsers |
| `src/cloud/`, `public/push.js` | Auth, sync, file access, browser alerts and service worker push handling |
| `supabase/` | SQL migrations, scheduled jobs, Edge Functions and backend tests |
| `e2e/` | Browser-level regression tests |

Built with React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide and Supabase. Inter is bundled via Fontsource. The ChatGPT shortcut uses the OpenAI brand mark from Lobe Icons. MyDay is independent of OpenAI and Apple. [Artwork notes](docs/artwork.md)
