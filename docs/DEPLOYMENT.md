# Put the test page online (HTTPS) from Windows

Bluefy needs an `https://` address. GitHub Pages gives one for free. No software to install.

**Before you start:** on a free GitHub account, Pages needs a **public** repository.
Anyone can then see these web files. They contain no passwords or personal data.
Upload only the files listed below.

## Steps

1. Sign in at https://github.com (or create a free account).
2. Click **+** (top right), then **New repository**.
3. Name: `smart-toothbrush-dashboard`. Choose **Public**. Tick **Add a README file**. Click **Create repository**.
4. Click **Add file**, then **Upload files**.
5. From your dashboard folder, drag these into the browser:
   - `bluetooth-test.html`
   - `style.css`
   - the whole `js` folder
6. Click **Commit changes**.
7. Open **Settings**, then **Pages**.
8. Under *Build and deployment*: Source = **Deploy from a branch**, Branch = **main**, folder = **/(root)**. Click **Save**.
9. Wait 1 to 5 minutes. Your page is at:

   `https://YOUR-USERNAME.github.io/smart-toothbrush-dashboard/bluetooth-test.html`

## Updating later

Upload the changed files again (step 4). Wait a few minutes, then reload the page in Bluefy.

## Internet use

The internet is needed to load the page. Sensor data then travels directly from the ESP32
to the iPhone by Bluetooth. Reloading the page needs the internet again.
