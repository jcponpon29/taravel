---
sessionId: session-261217-164156-1let
---

# Requirements

### Overview & Goals
Prepare custom development builds for Taravel using Expo Application Services / Expo Services (`EAS`) and `expo-dev-client` (Phase 14, Step 20) using an **Android-first workflow on Windows** (no Apple device or Apple Developer account required). This lets the app run native dependencies that Expo Go does not bundle (such as Mapbox, PowerSync/SQLite native extensions, and future native config plugins) on Android right away, while keeping the project iOS-ready and supporting free unsigned iOS compilation checks in EAS Cloud.

### Scope
#### In Scope
- Installing `expo-dev-client` compatible with Expo SDK 58 (`expo@~58.1.4`).
- Authenticating with Expo and linking the repository via `npx eas-cli@latest` (`login` and `build:configure`).
- Configuring `eas.json` with `development`, `development-simulator`, `preview`, and `production` build profiles while preserving Expo's `cli` metadata (`appVersionSource: "remote"`).
- Creating and installing the Android development build (`.apk`) from Windows and running Metro in dev-client mode (`npx expo start --dev-client`).
- Documenting how to keep iOS compatible without an Apple device or Apple Developer account, including optional unsigned iOS Simulator compile verification in EAS Cloud and future interactive iOS testing options.
- Validating the updated config locally (`npx tsc --noEmit`, `npm run lint`, `npx expo-doctor@latest`) so GitHub Actions (`Taravel CI`) stays green.

#### Out of Scope
- Modifying any project files automatically (per your request, this is a step-by-step plan for you to execute).
- Physical iOS device provisioning/signing (`eas device:create`, ad-hoc `.ipa` installs) — deferred until you have an iPhone/iPad and an Apple Developer Program membership.
- Paid Expo Simulators sessions (documented only as an optional future path if you want browser-based iOS Simulator testing on Windows).
- Installing Mapbox or PowerSync native SDKs yet (handled in their respective feature phases; once installed later, you will trigger a new development build).
- App Store / Google Play store submission (`eas submit`) or automated EAS builds inside GitHub Actions.

### Functional Requirements
- `expo-dev-client` is installed via `npx expo install expo-dev-client` so the SDK 58-compatible version is locked in `package.json` and `package-lock.json`.
- Project is linked to an Expo account (`extra.eas.projectId` and `owner` written to `app.json` by EAS CLI).
- `eas.json` defines:
  - `development` profile with `"developmentClient": true`, `"distribution": "internal"`, and `"android": { "buildType": "apk" }`.
  - `development-simulator` profile with `"developmentClient": true` and `"ios": { "simulator": true }` (unsigned iOS build — no Apple Developer account required).
  - `preview` profile with `"distribution": "internal"` and `"android": { "buildType": "apk" }`.
  - `production` profile with `"autoIncrement": true` backed by `"cli": { "appVersionSource": "remote" }`.
- Android development build produces an installable `.apk` in the cloud without requiring a local Android Studio/Gradle build or a paid Google Play account.
- iOS native compilation can optionally be verified in EAS Cloud via `development-simulator` without an Apple device or Apple Developer account, while physical iOS testing is cleanly deferred.
- Local quality checks (`npx expo customize tsconfig.json`, `npx tsc --noEmit`, `npm run lint`, `npx expo-doctor@latest`) continue to pass with exit code `0`.

### Platform & Account Prerequisites (Windows — No Apple Device / No Apple Developer Account)
- **Expo account (Free — required):** Sign up at `https://expo.dev/signup` if you don't already have one.
- **Android development build (Primary target — Works immediately on Windows, 100% Free):**
  - No Google Play Developer account is required for development or internal preview builds.
  - Works on either a physical Android phone (with installation from unknown sources / browser allowed) or the free local Android Emulator (via Android Studio).
- **iOS without an Apple device or Apple Developer account (Not a blocker for development):**
  - **What you do NOT need right now:** You do **not** need an iPhone, Mac, or $99/year Apple Developer account to build Taravel's core features, test on Android, or keep your Expo codebase iOS-compatible.
  - **What you CAN still do for free:** Keep `ios` config in `app.json` and optionally run an unsigned `development-simulator` cloud build (`"ios": { "simulator": true }`) to verify that native iOS code and config plugins compile without errors. (Because Windows cannot run Xcode's iOS Simulator locally, you won't launch that binary on Windows, only confirm it compiles.)
  - **When you want to interactively test iOS later (3 options):**
    1. **Expo Simulators (Paid Expo plan, no Mac or Apple Developer account needed):** Run your `development-simulator` build on an Expo-hosted remote iOS Simulator right in your Windows browser.
    2. **Access to a Mac (Free, no Apple Developer account needed):** Download the `development-simulator` build onto any Mac with Xcode installed and run it in the local iOS Simulator.
    3. **Physical iPhone + Apple Developer Program ($99/yr):** Register the device with `eas device:create` and build an ad-hoc `--profile development --platform ios` build (also required later when publishing to the Apple App Store).

# Technical Design

### Current Implementation
Inspected the repository against Expo SDK 58 (`package.json` has `expo@~58.1.4`) and Expo's current cloud build documentation:
- **`app.json`:** Already configured with:
  - `name`: `"Taravel"`, `slug`: `"taravel"`, `version`: `"1.0.0"`, `scheme`: `"taravel"`
  - `ios.bundleIdentifier`: `"com.taravel.app"`, `ios.supportsTablet`: `true`
  - `android.package`: `"com.taravel.app"`
  - `plugins`: `expo-router`, `expo-splash-screen`, `expo-sqlite`, `expo-secure-store`
  - **Missing (added automatically by EAS):** `extra.eas.projectId` and `owner`.
- **`package.json`:** Does **not** have `expo-dev-client` installed yet. Already includes native-capable packages like `expo-sqlite`, `expo-secure-store`, `expo-location`, `react-native-reanimated`, and `react-native-gesture-handler`.
- **`eas.json`:** Does **not** exist yet at the repository root.
- **`.gitignore`:** Already ignores `.env`, `.env.*` (except `.env.example`), `/ios`, `/android`, `*.apk`, `*.aab`, `*.ipa`, `*.jks`, `*.keystore`, `*.p12`, `*.pem`, `*.mobileprovision`.
- **`src/services/supabase.ts`:** Throws `Error('Missing Supabase environment variables')` on startup if `EXPO_PUBLIC_SUPABASE_URL` or `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is missing.
- **Git status:** Uncommitted local edits exist in `AGENTS.md` and `README.md` (plus untracked `.junie/`).

### Key Decisions
- **Adopt an Android-first development build workflow:** Build and test daily on Android (`.apk` on a physical Android phone or free local Android Emulator) so lack of an Apple device or Apple Developer account never slows down feature development.
- **Add an unsigned `development-simulator` profile (`"ios": { "simulator": true }`) to `eas.json`:** iOS Simulator builds are not code-signed, so EAS Cloud will not prompt for Apple credentials. This lets you keep `eas.json` ready for both platforms and optionally verify iOS native compilation after major native-dependency milestones (like Mapbox or PowerSync) at zero Apple cost.
- **Use `npx eas-cli@latest` (per `AGENTS.md` and Phase 14 guide):** Avoids stale global CLI versions and matches the project's `AGENTS.md` rule (`npx eas-cli@latest <command>`). On Windows, run interactive login/configure commands in **PowerShell / IntelliJ Terminal** if Git Bash has TTY input issues.
- **Keep `eas.json`'s generated `cli` section (`version` + `appVersionSource: "remote"`):** When editing `eas.json` after `npx eas-cli@latest build:configure`, do **not** delete the top-level `"cli"` block. Keeping `"appVersionSource": "remote"` ensures `"autoIncrement": true` in the `production` profile increments build numbers cleanly on Expo servers without mutating local files.
- **Explicitly set `"android": { "buildType": "apk" }` on `development` and `preview`:** Guarantees both profiles produce directly installable `.apk` files for physical Android phones/emulators (while `production` keeps Google Play's default `.aab`).
- **Keep Expo Continuous Native Generation (CNG):** Do **not** run `npx expo prebuild` or commit `android/` / `ios/` folders. EAS Cloud runs `prebuild` automatically from `app.json` + `package.json`.
- **Separate local `.env.local` (development) from EAS Environment Variables (preview/production):** Development builds load JS from your local Metro server (which reads local `.env.local`). Before running any standalone `preview` or `production` cloud build later, register `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Expo Services (`npx eas-cli@latest env:create` or the Expo Dashboard) so `src/services/supabase.ts` does not throw at runtime.

### Proposed Changes

#### 1. Install `expo-dev-client` & Link Project to Expo Services
Run from your project root (`C:\Users\jcdponpon\Documents\GitHub\taravel`) in **PowerShell** (recommended on Windows for interactive CLI prompts) or **Git Bash**:

```bash

# 1. Install SDK 58-compatible development client

npx expo install expo-dev-client

# 2. Log in to your Expo account (prompts for username/email & password)

npx eas-cli@latest login

# 3. Verify authentication

npx eas-cli@latest whoami

# 4. Initialize project ID in app.json and generate eas.json (choose "All" when asked for platform)

npx eas-cli@latest build:configure
```

*(Note: If `build:configure` asks whether to create an EAS project for `@<your-username>/taravel`, answer `Yes`. It automatically writes `extra.eas.projectId` and `owner` into `app.json` and creates `eas.json`.)*

#### 2. Recommended `eas.json` (Merged With Generated `cli` Block)
After `npx eas-cli@latest build:configure` creates `eas.json`, keep the generated `"cli"` version constraint and update the `"build"` profiles to match Phase 14:

```json
{
  "cli": {
    "version": ">= 16.0.0",
    "appVersionSource": "remote"
  },
  "build": {
    "development": {
      "developmentClient": true,
      "distribution": "internal",
      "android": {
        "buildType": "apk"
      }
    },
    "development-simulator": {
      "developmentClient": true,
      "ios": {
        "simulator": true
      }
    },
    "preview": {
      "distribution": "internal",
      "android": {
        "buildType": "apk"
      }
    },
    "production": {
      "autoIncrement": true
    }
  },
  "submit": {
    "production": {}
  }
}
```
*(Keep whatever exact `"version": ">= ..."` string `build:configure` writes for your installed `eas-cli`.)*

#### 3. Build & Run Android Development Build
```bash

# Trigger Android APK development build in EAS Cloud

# When prompted "Generate a new Android Keystore?", press Y (EAS manages it securely in the cloud)

npx eas-cli@latest build --profile development --platform android
```

Once the cloud build finishes:
1. **Install on a physical Android phone:** Scan the QR code printed in the terminal (or open the Expo Dashboard build URL -> **Install** button), download the `.apk`, allow installation from your browser if prompted, and install **Taravel**.
   - *(Alternatively, install [Expo Orbit](https://expo.dev/orbit) on Windows to install onto a USB-connected phone or Android Emulator in one click.)*
2. **Start Metro in dev-client mode** (from the project root, with phone and PC on the same Wi-Fi — or use `--tunnel` if firewall/Wi-Fi blocks LAN):
   ```bash
   npx expo start --dev-client
   ```
3. **Connect:** Open the installed **Taravel** development app on your phone and scan the Metro QR code (or tap the detected local dev server).

#### 4. Handling iOS Without an Apple Device or Apple Developer Account
You can safely skip `--platform ios` during day-to-day setup and proceed with Android. Use this strategy so iOS remains ready whenever you are:

1. **Keep iOS compatibility as you build on Android:**
   - Leave `expo.ios` (`supportsTablet`, `bundleIdentifier`, `icon`) intact in `app.json` and choose **All** during `npx eas-cli@latest build:configure`.
   - Use cross-platform Expo/React Native APIs (`react-native-safe-area-context`, `KeyboardAvoidingView` with `Platform.OS === 'ios' ? 'padding' : 'height'`, and iOS permission strings in `app.json` plugins when adding location/camera/maps).
2. **Optional free iOS native compile check (no Apple account or Apple device required):**
   After adding major native packages (such as Mapbox or PowerSync), you can verify that iOS compiles cleanly in EAS Cloud without Apple credentials using the unsigned simulator profile:
   ```bash
   npx eas-cli@latest build --profile development-simulator --platform ios --non-interactive
   ```
   - EAS Cloud builds the `.app` simulator archive without asking for Apple login or certificates.
   - *(Tip: Because EAS Free has a monthly cloud build quota, only run this at native-dependency milestones rather than on every commit.)*
3. **Future interactive iOS testing paths (choose whichever fits later):**
   - **Browser-based remote iOS Simulator on Windows (no Mac or Apple Developer account):** Expo's **Expo Simulators** feature (available on paid Expo plans) runs your `development-simulator` build on an Expo-hosted Mac with live browser preview and Metro `--tunnel` Fast Refresh (`npx eas-cli@latest simulator:start --platform ios ...`).
   - **Borrow/use a Mac (no Apple Developer account):** Download the `development-simulator` build on macOS and drag-and-drop it into Xcode's free iOS Simulator.
   - **Physical iPhone + Apple Developer Program ($99/year):** When ready for real-device QA or App Store release, register the iPhone with `npx eas-cli@latest device:create`, enable iOS Developer Mode, and run `npx eas-cli@latest build --profile development --platform ios`.

#### 5. Future Cloud Standalone Builds (`preview` / `production`) — Environment Variables
When you later run `--profile preview` or `--profile production` (standalone JS bundles without local Metro), configure the public Supabase variables in Expo Services so `src/services/supabase.ts` does not throw at launch:

```bash
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://ebjcytieohdverfxxvek.supabase.co" --environment preview --visibility plaintext
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value "YOUR_PUBLISHABLE_KEY" --environment preview --visibility plaintext
```
*(Repeat with `--environment production` before shipping a production build. Never store `GEMINI_API_KEY` or Supabase service role keys in `EXPO_PUBLIC_*`.)*

### File Structure
- **Added:**
  - `eas.json` — Expo Services build profiles (`development`, `development-simulator`, `preview`, `production`) and CLI config.
- **Modified:**
  - `package.json` & `package-lock.json` — adds SDK 58-compatible `expo-dev-client`.
  - `app.json` — adds `expo.extra.eas.projectId` and `expo.owner` (generated by EAS CLI; safe to commit).

### Architecture Diagram
```mermaid
graph LR
  Repo[Local Taravel Repo] -->|"eas build (tracked files only)"| EAS[EAS Cloud Build]
  EAS -->|"--profile development --platform android"| APK[Android Dev APK]
  EAS -->|"--profile development-simulator --platform ios (unsigned)"| Sim[iOS Simulator Archive]
  LocalEnv[.env.local] --> Metro[Local Metro: expo start --dev-client]
  APK <-->|"Live JS + Hot Reload"| Metro
  Sim -.->|"Compile check now; run later on Mac or paid Expo Simulators"| FutureIOS[Future iOS Testing]
```

### Risks
- **iOS-only UI/behavior quirks while developing Android-first:** Safe-area insets, keyboard avoidance, shadows, and iOS permission prompts (`NSLocationWhenInUseUsageDescription`, etc.) cannot be visually inspected on Android alone. Mitigate by using Expo's cross-platform primitives (`react-native-safe-area-context`, `expo-router`, NativeWind) and keeping `app.json` plugin configs complete for both platforms until you run an iOS QA pass.
- **EAS Free monthly build quota:** Cloud builds count against Expo's free-tier monthly quota (and iOS builds can have longer free-tier queue times). Use Android as your primary build, rely on Metro live reload for all JS/UI changes, and only trigger a new EAS build (or optional `development-simulator` iOS compile check) when adding/changing native modules or `app.json` plugins.
- **Future iOS `bundleIdentifier` global uniqueness (`com.taravel.app`):** Simulator builds do not validate App Store uniqueness, so `com.taravel.app` works fine now. Later, when you eventually register an Apple Developer account and sign a real iOS build, if `com.taravel.app` is already taken on Apple's Developer Portal, update `expo.ios.bundleIdentifier` (and optionally `expo.android.package`) to a unique reverse-domain ID such as `com.<your-handle>.taravel`.
- **When you must rebuild vs when Metro reload is enough:** Regular JS/TS/UI edits reload instantly via `npx expo start --dev-client` with **no** new EAS build. You only need to re-run `eas build --profile development --platform android` when adding/upgrading native packages (like Mapbox or PowerSync), modifying `app.json` native config/plugins, or upgrading the Expo SDK.
- **Windows Git Bash interactive prompts:** `eas login` and `eas build:configure` use interactive CLI prompts that can occasionally freeze or garble arrows in Git Bash (`MINGW64`). Run them in **PowerShell** or **IntelliJ's PowerShell terminal** if prompts don't respond cleanly.
- **Uncommitted files & `.env.local` in EAS uploads:** EAS only uploads files not ignored by `.gitignore`. Keep `.env.local` and `supabase/.env.local` gitignored (already verified), and review `git status` (`AGENTS.md`, `README.md`) before committing EAS config files.

# Testing

### Validation Approach
Verify that adding `expo-dev-client`, `eas.json`, and `extra.eas.projectId` keeps all local and GitHub Actions quality gates green before triggering cloud builds, then validate the installed development build connects cleanly to local Metro.

### Key Scenarios
1. **Pre-build local quality checks:** Run in sequence from the project root and confirm exit code `0`:
   - `npx expo customize tsconfig.json`
   - `npx tsc --noEmit`
   - `npm run lint`
   - `npx expo-doctor@latest`
2. **EAS authentication & project link check:**
   - `npx eas-cli@latest whoami` prints your Expo username.
   - `app.json` contains `expo.extra.eas.projectId` and `eas.json` is valid JSON.
3. **Android development build & live reload check:**
   - `npx eas-cli@latest build --profile development --platform android` completes in the Expo Dashboard and produces a downloadable `.apk`.
   - Installed **Taravel** dev client launches on Android, connects to `npx expo start --dev-client`, loads `.env.local` Supabase env vars without throwing `'Missing Supabase environment variables'`, and reflects a hot-reloaded UI edit.
4. **Optional unsigned iOS native compile check (no Apple account required):**
   - `npx eas-cli@latest build --profile development-simulator --platform ios --non-interactive` succeeds in the Expo Dashboard without prompting for Apple credentials, confirming native iOS plugins and pods compile cleanly.

### Edge Cases
- **Same Wi-Fi / Windows Firewall blocking Metro (`192.168.x.x:8081`):** If the installed development build cannot connect to local Metro over LAN, allow Node.js through Windows Defender Firewall on Private networks or start Metro with `npx expo start --dev-client --tunnel`.
- **Android Keystore prompt:** On the first Android build, accept `Y` when EAS asks to generate a new Android Keystore so credentials are managed remotely instead of creating local `.jks` files.
- **Switching back to Expo Go:** Installing `expo-dev-client` switches `npx expo start` to default to development build mode; you can still press `s` in the Metro terminal to toggle between development build and Expo Go if needed before native-only libraries (like Mapbox) are added.

# Delivery Steps

### ✓ Step 1: Install expo-dev-client and authenticate with Expo Services
The SDK 58-compatible `expo-dev-client` package is installed and your terminal is authenticated with your Expo account.

- Run `npx expo install expo-dev-client` from the project root so `package.json` and `package-lock.json` record the SDK 58-compatible version.
- Create an Expo account at `https://expo.dev/signup` if you do not have one yet.
- Run `npx eas-cli@latest login` (prefer PowerShell / IntelliJ Terminal on Windows for interactive prompts) and verify with `npx eas-cli@latest whoami`.

### ✓ Step 2: Initialize EAS project and configure eas.json build profiles
The repository is linked to Expo Services via `app.json` and `eas.json` contains the `development`, `development-simulator`, `preview`, and `production` build profiles.

- Run `npx eas-cli@latest build:configure`, confirm creating/linking the EAS project when prompted, and select **All** platforms so the project stays iOS-ready.
- Confirm `app.json` now includes `expo.extra.eas.projectId` (and `expo.owner`) alongside existing `com.taravel.app` identifiers and plugins.
- Update the generated `eas.json` to add `"android": { "buildType": "apk" }` under both `development` and `preview`, add the unsigned `"development-simulator"` profile (`"developmentClient": true`, `"ios": { "simulator": true }`), and keep `"autoIncrement": true` under `production` alongside the generated `"cli"` block (`"version"` and `"appVersionSource": "remote"`).

### ✓ Step 3: Validate configuration locally and commit EAS setup
All local CI checks pass with the new EAS configuration and the build setup files are safely committed without any secrets.

- Run `npx expo customize tsconfig.json`, `npx tsc --noEmit`, `npm run lint`, and `npx expo-doctor@latest` and confirm all pass with exit code `0`.
- Verify `git status` shows only safe files (`package.json`, `package-lock.json`, `app.json`, `eas.json`) and no secret files (`.env.local`, `supabase/.env.local`).
- Commit the EAS configuration changes using a conventional commit message (e.g., `chore(eas): configure expo-dev-client and EAS build profiles`) and push so GitHub Actions `Taravel CI` verifies the changes.

### ✓ Step 4: Build and run the Android development build
An Android `.apk` development build is built in EAS Cloud, installed on your Android device or emulator, and connected to local Metro.

- Run `npx eas-cli@latest build --profile development --platform android` and press `Y` when asked to generate a new EAS-managed Android Keystore.
- When the cloud build finishes, install the generated `.apk` on your Android phone via the QR code / Expo Dashboard **Install** link (or via Expo Orbit for a USB-connected phone/emulator).
- Start Metro with `npx expo start --dev-client` (use `--tunnel` if Windows Firewall blocks LAN connections) and open the installed **Taravel** development app to verify it loads cleanly with local `.env.local` values.

### ✓ Step 5: Keep iOS ready without an Apple device or Apple Developer account (Optional compile check)
iOS native compatibility is preserved without needing an iPhone, Mac, or Apple Developer Program membership, with a clear path when you are ready to test on iOS later.

- Continue day-to-day feature development and testing on your Android development build (Step 4) while using cross-platform Expo/React Native APIs (`SafeAreaView`, `Platform.OS`, and `app.json` iOS permission strings for native plugins).
- Optionally, after adding native dependencies (like Mapbox or PowerSync), run `npx eas-cli@latest build --profile development-simulator --platform ios --non-interactive` to verify iOS native compilation in EAS Cloud without Apple credentials.
- Defer interactive iOS UI testing until you choose one of the three future paths: a paid Expo plan with **Expo Simulators** (browser-based remote iOS Simulator on Windows), running the `development-simulator` build on a Mac's Xcode Simulator, or signing a physical-device build once you have an iPhone and an Apple Developer Program account.