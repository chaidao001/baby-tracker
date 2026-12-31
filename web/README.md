# Cubby web app guide

[Project overview](../README.md) · [Install on iPhone](#on-each-iphone) · [Share a journal](#share-a-journal) · [Import from Nara](#import-from-nara-baby) · [Privacy and backups](#access-and-sync) · [Local development](#development)

[First profile](previews/Phone.png) · [Activity](previews/Activity.png) · [Feeding](previews/Feeding.png) · [Growth](previews/Growth.png) · [Growth chart](previews/Journal.png) · [Review import](previews/Import.png) · [History](previews/History.png) · [Sharing](previews/Sharing.png)

## Daily tracking

- **Activity** shows the latest feeding, sleep, diaper, pumping session, growth measurements, vaccine and health record. Tap **+** on a card to add a record. Tap **Show more** to see recent details and notes. Tap an entry to edit it, or **Show all** to open the full history for that category.
- Under **Feeding**, choose Bottle, Breastfeed, Combo feed or Solids. Record breast milk and formula volumes, formula name, time on each side, starting and ending side, or meal and foods. For sleep and pumping, enter a duration or an end time. Cubby calculates the duration when you enter an end time.
- **History** lists all saved records. Choose a category to filter the list. The app starts empty. All previews use fictional data.

## Publish from a Mac

1. Install [Node.js](https://nodejs.org/) 22.13 or newer. Open the `web` folder in Finder and double-click **Publish Cubby.command**.
2. Sign in to Netlify. For your first site, choose **Create & configure a new project** and select your team. If you already have a site, [update the existing installation](#update-an-existing-installation).
3. Keep the HTTPS address that opens after deployment. Use the same address on every phone that will share a journal.

The script installs dependencies, runs the tests and publishes the web app and its sharing function using the Netlify CLI. Uploading only `public/` leaves out the function required for sharing. Hosting usage depends on your Netlify plan. You can install the web app without an Apple developer membership.

Each new installation starts empty. To move a private journal from a Mac preview, use **Settings → Export backup** on the Mac, then **Restore backup** on the phone. Restoring replaces the records in that installation.

## Update an existing installation

Run **Publish Cubby.command** on the Mac. If this folder contains a local `.cubby-site` file, the script targets the existing project named in that file. Otherwise, if prompted, choose **Link this directory to an existing project** and select the project that matches the address on the phone. Keeping the same site address lets the installed app keep using its existing records.

If Safari keeps showing an old version, save any open form. Open `/latest.html` at your same Netlify address in regular Safari. This page waits for the updated worker before returning to Cubby. If the page is missing, check the production deployment in Netlify. Keep the app icon and website data. Removing them can erase local records.

On each page load Cubby requests its files from the live site first. A connection error, an eight-second timeout or a server error triggers the offline copy. A complete download is required to replace that copy. Cubby checks for worker updates on launch, when returning to the foreground and when connectivity returns. It waits for an open form to close before reloading. You can also tap **Settings → Check for updates**.

## On each iPhone

1. Open the published HTTPS site in Safari. Tap **Share → Add to Home Screen**, enable **Open as Web App** if offered, then tap **Add**. Use the installed app for setup and sharing. Safari and the installed app can have separate stores.
2. Open Cubby from its icon. It opens directly to your journal. New installations start with **Add your baby**, **Import from Nara** and **Join a journal**.
3. Cubby requires no account, password or Face ID for new installations. Anyone who can open Cubby on the unlocked device can read and edit its records. Keep your device and its website data secure.

If you enabled the app lock in an earlier version, select **Turn off app lock** on the lock screen, then tap **Unlock Cubby** and verify your original passkey once. This keeps existing records and shared access. To keep the lock, leave that option unchecked. If the app is already open, use **Settings → Lock now** to reach that screen.

## Share a journal

1. The owner opens the profile and chooses **Share → Create invitation** after entering a label. Send the link privately. Each device needs its own invitation.
2. On the other phone, open the installed app and choose **Join a journal** on the first screen or in the profile menu. Paste the invitation and choose **Request access**. A [device code](previews/Request.png) appears.
3. Within 24 hours of creating the invite, the owner opens **Sharing**. If the panel is already open, tap **Check requests**. Compare the code by phone or in person. Only select [Approve matching code](previews/Approve.png) if the codes match. A label alone cannot identify an editor.
4. Keep the second app open or tap **Check access**. The approved journal appears automatically. To add another device of your own, use the same steps. Each installation has its own keys.

When upgrading from an earlier Cubby release, open the original app on its existing site. It automatically encrypts earlier unprotected records in place. The saved data is replaced only after encryption succeeds. Previously shared journals continue to sync under their original permissions. Previously sent legacy links retain their old behavior until used, canceled or expired. To switch a legacy journal to device approvals, have the owner refresh the journal, then choose **Sharing → Stop sharing** and send fresh invitations. This ends the old sharing session for everyone. Each device retains its last saved records.

## Import from Nara Baby

1. Save a CSV export from Nara Baby to Files on your iPhone. To try Cubby first, the [sample CSV](public/assets/nara-example.csv) contains fictional records. You can also download it from the import screen. Cubby starts empty.
2. For a new profile, tap **Import from Nara** on the first screen or under **Settings → Add baby**. To add records to an existing profile, select the baby and use **Settings → Import from Nara**.
3. Choose the CSV and confirm the baby, birthday and WHO chart. If the file includes several babies, select one at a time. For an existing profile, Cubby checks the birthday and chart when the export includes them.
4. Review the categories and uncheck any you want to leave out. **Include notes** is checked by default when notes are available. Uncheck it to leave notes out of this import. Tap **Import** to save. The CSV stays on your device. Records and notes added to a shared profile sync with its editors.
5. Open **History** to filter, edit or delete imported records. Only growth measurements appear on WHO charts.

Cubby reads English Nara CSV headers, including a table title above the header, and uses the dates and times shown in the file. It supports growth, vaccines, diapers, sleep, breastfeeding, bottles, combination feeds, solids, pumping and medical records for medication and temperature. Medical records appear under **Health**. If an earlier import left out a category, import again on the same profile and select the missing category. Cubby skips matching records. Other activities, photos and caregiver details are excluded. Use files up to 32 MB. Available browser storage and the shared journal size limit may require selecting fewer categories.

If a row ends early, Cubby can fill the missing trailing fields with blanks. It also ignores extra empty cells at the end. Review any adjustments before saving. When a row contains extra values that cannot be aligned, the preview reports the first affected line and column counts.

For older versions that reject an entire file, open [Check Nara CSV.html](Check%20Nara%20CSV.html) on your Mac. This offline checker displays only line numbers and column counts. If the final row alone is one field short and the last column is the activity ID, **Save a copy** inserts one comma before the last line ending. Import that copy and verify the details in the preview. The original stays unchanged.

Growth readings for each date combine into one check-in. Cubby fills missing values and keeps existing measurements and notes. Conflicting new values for the same measurement and day are skipped. Height defaults to lying length through day 730 and standing height from day 731. You can change the position in History. Activities use the export's activity ID for duplicate detection, or the recorded time, type and details when no ID is present.

The sample is an independent example. Compatibility checks also used the public [fictional Babygraph fixtures](https://github.com/tyrelsouza/babygraph/tree/HEAD/fixtures).

## Access and sync

- The owner and editors can change the profile, measurements, imported activities and notes. Only the owner can invite or remove editors. Use **Sharing** to cancel a pending link, remove an editor, or stop sharing. Removing access stops future sync. Copies already downloaded can remain on a device.
- The selected journal refreshes about every 20 seconds while visible and when the app returns to the foreground. A form stays open until you finish. Tap **Refresh** for an immediate check. Different check-in dates merge automatically. If two people edit the same check-in, the later save is blocked. Review both changes before trying again.
- Private profiles work offline. Shared journals show their last saved copy offline and need a connection to save. Measurements are stored in metric units. Your display preference stays on your device.
- Cubby encrypts local profiles, records, notes, editor credentials and the device private key with Web Crypto AES-256-GCM. A non-exportable key in the browser’s IndexedDB opens the journal automatically. Encryption at rest does not restrict access for someone using this device. Clearing website data, deleting the installation or changing domains can break access.
- For new journals the owner generates a separate random AES-256-GCM key. New invitation links contain a one-use request token and journal identifier. After confirmation the owner encrypts the journal key for each device using its RSA-OAEP public key. The owner rotates the journal key when removing an approved device. Devices retain any records already downloaded.
- Netlify Blobs holds the encrypted journal, encrypted editor labels, encrypted journal keys, public keys, token hashes and access metadata. The hosting provider also sees ordinary network metadata and serves the app code. Protect the Netlify account and deploy only trusted code. The public site address and a private invitation link serve different purposes.
- **Settings → Export backup** is a manual plain-text record export. Protect those files separately. Importing a record export requires access to a working installation and does not transfer sharing permissions. Stop or leave existing shared journals before replacing all profiles with an export.

## Using the charts

- Open **Growth** and choose **Weight**, **Height** or **Head size**. Each row shows the latest reading for that measurement. Switch between **Calendar**, **Graph** and **Entries** at the top.
- The nine gold curves mark the WHO 2nd, 5th, 10th, 25th, 50th, 75th, 90th, 95th and 98th percentiles. Teal dots show your baby's measurements. A teal line connects them once you have readings on at least two dates. Tap a dot or use the arrow keys to see the date, age, value and percentile. Choose **Percentile trend** for the changes in rank over time.
- Enter any combination of measurements for a day. Use **History** to edit or delete a visit. Changing units preserves the original values. Imperial weights use decimal pounds, so 7 lb 8 oz is 7.5 lb.
- Percentiles use chronological age in calendar days from birth through day 1,856. The app does not correct for prematurity. Consult a pediatrician for interpretation or questions about premature babies.

## Data and calculations

The offline CSV includes 11,142 daily LMS rows from the World Health Organization Child Growth Standards expanded percentile tables for girls and boys.

- [Weight for age](https://www.who.int/tools/child-growth-standards/standards/weight-for-age)
- [Length and height for age](https://www.who.int/tools/child-growth-standards/standards/length-height-for-age)
- [Head circumference for age](https://www.who.int/tools/child-growth-standards/standards/head-circumference-for-age)

Cubby uses the LMS transformation and standard normal CDF with the [WHO Anthro](https://github.com/WorldHealthOrganization/anthro/blob/b776d8a12b1c97369c748b561159fd2ec4f4db58/R/z-score-helper.R) weight tail extension. It adds 0.7 cm for standing measurements through day 730 and subtracts 0.7 cm for lying measurements from day 731. The original measurement remains in History.

Cubby is an independent journal and does not provide medical diagnoses.

## Development

From `web/`, run `npm ci`, then `npm test` and `npm start`. Open [the local preview](http://127.0.0.1:4186/). The local server uses Netlify’s storage emulator in `.cubby-data/`. Invitation links on this address are for local testing only. Use the published HTTPS site to connect phones.

Use localhost for development. Plain HTTP on a Wi-Fi address cannot run the secure journal. The production handler is [journal.mjs](netlify/functions/journal.mjs). The site publishes `public/` and bundles the function, with no database credentials to configure. Increment the version in [sw.js](public/sw.js) for each release and list any new offline assets there.

Keep real exports, backups, invitation links, `.cubby-site`, `.cubby-data/` and `.netlify/` out of Git and release packages. Use fictional records in tests, screenshots and bug reports. The [import tests](tests/nara.test.js) check the public sample CSV against a reviewed copy’s fingerprint.
