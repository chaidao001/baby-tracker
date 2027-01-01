# Cubby

Cubby is a baby journal you can install on your iPhone from Safari. Log everyday care, follow growth on [WHO percentile charts](https://www.who.int/tools/child-growth-standards/standards), and invite another caregiver to edit the same journal. Each installation starts empty. No Cubby account is required.

The layouts for Cubby’s **Activity** and **Growth** screens were copied from [Nara Baby & Pregnancy Tracker](https://apps.apple.com/us/app/nara-baby-pregnancy-tracker/id1444639029). Cubby is an independent project with no affiliation with Nara.

<p align="center">
  <img src="web/previews/Activity.png" width="30%" alt="Activity showing the latest feed, nap, diaper change and pumping session">
  <img src="web/previews/Growth.png" width="30%" alt="Growth summary with weight, height and head circumference percentiles">
  <img src="web/previews/Journal.png" width="30%" alt="Weight measurements plotted against nine WHO percentile curves">
</p>

The screenshots and [sample Nara CSV](web/public/assets/nara-example.csv) use fictional records.

## Install on iPhone

1. Open your Cubby site’s HTTPS address in Safari. If you’re setting up a site for the first time, [deploy the web app](#deploy-the-web-app) first.
2. Tap **Share → Add to Home Screen**. Turn on **Open as Web App** if offered, then tap **Add**.
3. Open Cubby from its Home Screen icon before adding records. Safari and the installed app can store data separately.
4. Fill in the form and tap **Create profile**, or choose **Import from Nara** or **Join a journal**.

## Use Cubby

- **Activity** — Tap **+** to record a feed, sleep, diaper change, pumping session, measurement, vaccination, or health event. Open **History** to filter or edit entries.
- **Growth** — Choose **Weight**, **Height**, or **Head size** and open **Graph**. Tap a point to see the measurement, age, and percentile. Choose **Percentile trend** to follow changes in rank.
- **[Import from Nara](web/README.md#import-from-nara-baby)** — Select a Nara Baby CSV and review the categories before saving. Notes are included by default when available.
- **[Share a journal](web/README.md#share-a-journal)** — Use **Share → Create invitation** and send the link privately. The other caregiver chooses **Join a journal** on their device. Compare the device codes before approving access.

Cubby uses chronological age from birth through day 1,856, without adjusting for prematurity. A pediatrician can help interpret the [growth charts](web/README.md#using-the-charts).

## Privacy and backups

Private journals stay on the device and work offline. For shared journals, Cubby encrypts records on the device before syncing through Netlify. Editors can view the last saved copy offline and need a connection to save changes. Publishing the app does not give visitors access to a family’s journal.

Cubby opens automatically on an unlocked device. Before clearing website data, removing the app, or moving to a new address, use **Settings → Export backup**. Backups contain **unencrypted records**. Keep backups, real CSV exports, and invitation links out of Git and public issues.

[How access, encryption, and backups work](web/README.md#access-and-sync)

## Run locally

Install [Node.js](https://nodejs.org/) 22.13 or newer. Run these commands from the repository root.

```sh
cd web
npm ci
npm test
npm start
```

Open [http://127.0.0.1:4186](http://127.0.0.1:4186). The development server uses a local Netlify Blobs emulator. For a walkthrough without personal data, import the sample CSV linked above.

## Deploy the web app

On a Mac with Node.js installed, double-click [Publish Cubby.command](web/Publish%20Cubby.command) in the `web` folder. Sign in to Netlify and create a project or select an existing one. The script installs dependencies, runs the tests, and publishes the app and its sharing function. Use the same project and address for updates.

For a Git-based Netlify deployment, set the base directory to `web`. The [Netlify configuration](web/netlify.toml) sets the publish directory to `public` and the functions directory to `netlify/functions`. Sharing requires the function and Netlify Blobs.

[Setup, updates, and troubleshooting](web/README.md) · [WHO data and calculations](web/README.md#data-and-calculations)

<details>
<summary>Standalone SwiftUI growth tracker for iOS 17 and later</summary>

The separate native app tracks growth offline and stores profiles locally. It has no shared journals or Nara import. To try it, open [Cubby.xcodeproj](Cubby.xcodeproj) in Xcode, choose the Cubby scheme and an iPhone simulator, then press **⌘R**. For a physical device, select your development team and a unique bundle identifier under **Signing & Capabilities**.

Run `./Tools/check.sh` on a Mac to test the Swift models and WHO calculations. The [WHO importer](Tools/import_who.py) updates the [Swift reference table](Cubby/WHO/Standards.csv). When refreshing both apps, also update the [web reference table](web/public/assets/standards.csv) and run both test suites.

[Welcome](Previews/Welcome.png) · [Growth chart](Previews/Growth.png) · [Check-in](Previews/Visit.png)

</details>
