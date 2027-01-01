# Import a schedule

From **Home**, choose **Import schedule**. Type or paste one item per line, drag files into the dialog, choose several files or tap **Camera**. You can also paste a screenshot. Choose **Preview tasks** to run extraction on your device. Review titles, dates and times, then expand **Details & reminders** to edit locations, categories, notes, end times, repetition and alerts. Clear the checkbox on any row you want to skip. Only **Add tasks** writes the selected rows to MyDay.

English text, printed images and clear high-contrast pages work best. For example, try the following.

```text
Submit maths assignment next Friday at 5 PM
Physics every Tuesday at 9 AM in Room 4 | Bring safety glasses
Urgent submit form tomorrow at 14:00
```

* Local parsing uses English date expressions and the device's local time zone. Prefer explicit AM/PM or 24-hour times and ISO dates. Check ambiguous dates, multiple deadlines and yellow review warnings. Unscheduled items remain visible in Pending. A date without a time is an all-day task.
* Duplicate detection compares normalized titles, dates and times against existing tasks and the selected rows. Edit a duplicate to make it distinct, or deselect its first occurrence.
* OCR uses a bundled English Tesseract worker and language model. PDF.js reads digital text and renders scanned pages for OCR. No OCR API key is needed. Handwriting, skewed images, overlapping columns, mixed text and image PDFs, and merged cells can give poor results. Crop and straighten a photo or use optional AI with consent.
* Supported inputs include JPG, PNG, HEIC/HEIF, WebP, TXT, PDF, DOCX, XLSX, CSV, TSV and ICS. Legacy Word 97–2003 documents and BIFF8 Excel files support basic text and values. Convert encrypted documents, complex legacy files or unsupported binary layouts to DOCX/XLSX, CSV or PDF first. Office macros are never executed. Embedded Office images should be imported separately.
* Use a CSV or spreadsheet with a title, date and time for best results. Optional columns include end time, priority, location, notes, category, repeat and reminders. Repeat accepts ordinary terms such as weekly or a simple iCalendar RRULE. Reminders are comma-separated minutes before the deadline. Use a MyDay backup for full-fidelity recovery, including attachments.
* A weekday grid can use times as rows and days as columns or vice versa. Recognized classes start on the next matching weekday, including today, and repeat weekly. Confirm the first date and set **Repeat until** to the last day of the term. Blank cells are skipped.

```csv
Time,Monday,Wednesday,Friday
09:00 - 10:00,Mathematics,Physics,Mathematics
11:00 - 12:00,,Chemistry,English
```

* ICS imports events and to-dos, local or zoned start times, supported recurrence rules and relative alarms. A multi-day event becomes a single task. Verify time zones, recurrence exclusions, count-limited series and unsupported RRULEs in the preview. Count-limited series are imported as one task to avoid creating an unbounded series.
* Each batch accepts up to 12 files with a maximum of 15 MB per file and 40 MB total. Keep PDFs to 30 pages and sheets to 2,000 rows. Preview up to 300 tasks per batch. Large documents should be split before import.

## Optional AI for handwriting and difficult schedules

AI is independent of the ChatGPT shortcut. It requires a configured Supabase project, a verified signed-in user and an HTTPS vision model endpoint compatible with Chat Completions, JSON object responses and JPEG data URLs.

1. Apply all Supabase migrations, including `20261231000300_ai.sql`. The quota function is restricted to the service role. It limits each verified account to ten requests per UTC day, including failed provider requests.
2. In Supabase under **Edge Functions → Secrets**, add `AI_CHAT_URL` with the complete HTTPS chat completions URL from your provider, `AI_MODEL` with its vision model identifier and `AI_API_KEY` with the server credential. Keep the key out of Git, frontend variables and client code. Set a spending cap with the provider and restrict signups where appropriate. Provider costs and retention vary.
3. From the linked project directory run `npx supabase functions deploy extract-schedule`. This function verifies the bearer token with Supabase Auth. Keep the project's function configuration in place.
4. Sign in, open **Import schedule**, add your content, check the consent box and choose **Send to AI & preview**. Each new preview needs consent again. Changes to selected files or text reset consent. Choose local extraction whenever you prefer to keep the source on the device.

The AI request contains the typed text, extracted document text, selected photos and rendered PDF pages as applicable, plus the local reference date. The client limits each request to six images or pages and 24,000 characters, with a total image payload under 6.1 MB. No existing tasks or unrelated attachments are sent. The function forwards only the selected content and reference date to the configured model. It stores an account ID, quota date and counter, without document content. Check provider privacy terms before submitting confidential material. Saved tasks sync to your private account when cloud sync is active.
