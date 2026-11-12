# Markdown Monkey for Android

A standalone Android app with the same WYSIWYG markdown editor as the VS Code
extension: heading 1–6, bold, italic, underline (saved as `<u>text</u>`),
strikethrough, inline code, text color (saved as
`<span style="color: …">`), bulleted/numbered/task lists, quotes, code blocks,
horizontal rules, tables (saved as GitHub-flavored markdown), collapsible
sections (`<details>`), links, and undo/redo. Table row/column buttons appear
at the end of the toolbar while the cursor is in a table.

## Using the app

The menu in the top bar has:

- **Save** / **Save as…**: writes the document as a `.md` file anywhere the
  Android file picker can reach (device storage, SD card, Google Drive, …).
- **Open…**: opens a `.md` file. You can also open markdown files straight from
  a file manager or another app with *Open with → Markdown Monkey*.
- **New**: starts an empty document.
- **Export as PDF…**: opens Android's print screen. Choose **Save as PDF** as the
  printer, then the download button, to save the PDF. Paper size and orientation
  can be changed there too. Collapsed sections are printed expanded.

The title shows `•` when there are unsaved changes, and the app asks before
discarding them. Tap a link, then the 🔗 button and **Open**, to open it.

## Building

Requirements: Node.js 18+ (20+ for the page tests), JDK 17, and the Android SDK (Android Studio installs
it). The build runs `npm ci` in the repository root by itself the first time, and
again whenever `package-lock.json` changes. From the repository root:

```sh
cd android
./gradlew assembleDebug     # APK in app/build/outputs/apk/debug/
./gradlew installDebug      # or install on a connected device / emulator
```

Or open the `android/` folder in Android Studio and press Run.

GitHub Actions builds a debug APK for every push to `main` and every pull
request (*Actions → Android app → markdown-monkey-debug-apk*).

## Release builds

Pushing a version tag builds a signed release APK and the VS Code extension
(`markdown-monkey-<version>.vsix`) and attaches both to a GitHub Release for
that tag (*Actions → Release*):

```sh
git tag v0.2.0
git push origin v0.2.0
```

The tag sets the version: `v1.2.3` becomes versionName `1.2.3` and versionCode
`1002003`, and the extension's version `1.2.3`. A tag with a suffix such as `v1.2.3-beta.1` is published as a
pre-release. To rebuild an existing tag, run the workflow by hand from the
Actions tab and enter the tag.

### Signing key (one time)

Android only installs signed APKs, and updates must be signed with the same key,
so keep the keystore and its password somewhere safe (a password manager). If
you don't have one yet, create it with the JDK's `keytool` (in `android/`, where
`.gitignore` already keeps it out of git):

```sh
keytool -genkeypair -v -keystore markdown-monkey.jks -alias markdown-monkey \
  -keyalg RSA -keysize 4096 -validity 10000
```

Then add these repository secrets under *Settings → Secrets and variables →
Actions → New repository secret*:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | output of `base64 -w0 markdown-monkey.jks` (macOS: `base64 -i markdown-monkey.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `markdown-monkey` (the `-alias` above) |
| `ANDROID_KEY_PASSWORD` | the key password; can be left out when it's the same as the keystore password (keytool's default) |

Without these secrets the workflow still runs but publishes
`markdown-monkey-<version>-unsigned.apk`, which can't be installed.

To build a signed release locally, set the same values as environment
variables: `ANDROID_KEYSTORE_FILE` (path to the `.jks`),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`,
then run `./gradlew assembleRelease`.

## How it works

- `web/` is the editor page. `web/main.ts` reuses the extension's editor
  (`../webview/editor.ts`, `../webview/toolbar.ts`, `../webview/style.css`) and
  talks to the app through a small JavaScript bridge. The Gradle build runs
  `npm run build:android-web` to bundle it into the app's assets
  (`app/build/generated/editorAssets/editor/`).
- `MainActivity.kt` hosts the page in a WebView, served by `WebViewAssetLoader`,
  and does the file work with the Storage Access Framework. PDF export prints
  the WebView with Android's `PrintManager`; `web/android.css` has the print
  layout (no toolbar, light colors, page margins).
- `npm run test:android` checks the editor page in headless Chromium at phone
  size with a fake bridge.
