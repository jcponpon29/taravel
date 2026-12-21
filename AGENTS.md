# Taravel — AI Development Instructions

## Project Overview

Taravel is an AI-powered, cross-platform, offline-first mobile travel companion designed for Android and iOS.

Its primary features include travel itinerary planning, expense tracking and splitting, destination discovery, interactive maps, visited destination tracking, collaborative trips, and AI-powered travel assistance.

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Technology Stack

- React Native with Expo
- TypeScript
- Expo Router
- NativeWind
- React Native Reanimated
- Zustand
- TanStack Query
- React Hook Form
- Zod
- Supabase Auth
- PostgreSQL and PostGIS
- Supabase Edge Functions
- Supabase Storage
- SQLite
- PowerSync
- Mapbox
- Google Places API
- Google Gemini API
- GitHub Actions
- Expo Application Services

## Development Environment

- IntelliJ IDEA
- Gemini AI coding assistant
- Git Bash
- GitHub
- npm package manager

## Architecture Rules

- Use a modular, feature-based architecture.
- Use strict TypeScript.
- Avoid unnecessary use of the `any` type.
- Separate UI components from business logic.
- Keep navigation inside the Expo Router application directory.
- Place API integrations inside dedicated services.
- Use Zustand for shared client-side state.
- Use TanStack Query for remote API state.
- Use SQLite and PowerSync for offline-first synchronized travel data.
- Do not introduce unnecessary architectural complexity.

## Coding Standards

- Write clean, reusable and maintainable code.
- Follow SOLID principles where appropriate.
- Avoid duplicated business logic.
- Use descriptive variable and function names.
- Validate external inputs using Zod.
- Implement appropriate error handling.
- Handle loading, empty, offline and error states.
- Follow accessibility and responsive design best practices.

## Security Requirements

- Never hardcode credentials or API keys.
- Never expose the Gemini API key to the mobile client.
- All Gemini API requests must pass through authenticated backend functions.
- Enable Row Level Security on exposed Supabase tables.
- Validate trip membership and ownership before accessing private data.
- Protect personal information and location data.
- Implement API rate limiting and request validation.

## Offline-First Requirements

- Core itinerary and expense features must function without internet access.
- Store supported travel data locally.
- Queue offline changes for synchronization.
- Handle synchronization conflicts explicitly.
- Clearly indicate when cloud-based features are unavailable offline.

## Git Workflow

- Main branch: stable production code.
- Develop branch: integrated development code.
- Feature branches: individual feature development.
- Use conventional commit messages.
- Do not commit secrets or generated build artifacts.

## AI Development Behavior

Before implementing a feature:

1. Review the existing project architecture.
2. Identify affected files and dependencies.
3. Check official documentation for package compatibility.
4. Provide an implementation plan for substantial changes.
5. Implement the feature without modifying unrelated functionality.
6. Run relevant tests, linting and TypeScript checks.
7. Summarize changes and unresolved issues.

Do not overwrite working functionality without justification. Do not fabricate successful test results. Prioritize security, performance, maintainability and offline usability.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Expo & Native Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
