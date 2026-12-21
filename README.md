# Taravel — Your Travel Buddy

Taravel is an AI-powered, offline-first mobile travel companion designed to simplify travel planning, destination discovery, expense management, and shared travel experiences.

## Core Features

- AI-powered itinerary planning
- Interactive travel maps
- Travel expense tracking and splitting
- Offline itinerary accessibility
- Destination discovery
- Visited destination tracking
- Collaborative trip planning
- Personalized travel recommendations

## Technology Stack

| Layer | Technology |
|---|---|
| Mobile | React Native + Expo |
| Language | TypeScript |
| Navigation | Expo Router |
| UI | NativeWind |
| Backend | Supabase |
| Database | PostgreSQL + PostGIS |
| Offline | SQLite + PowerSync |
| AI | Google Gemini API |
| Maps | Mapbox |
| Development | IntelliJ IDEA + Gemini |
| Version Control | GitHub |

## Getting Started

### Prerequisites

- Node.js LTS
- npm
- Git
- IntelliJ IDEA
- Expo Go or Expo development build
- Supabase project

### Installation

```bash
git clone https://github.com/YOUR_USERNAME/taravel.git
cd taravel
npm ci
```

### Environment Configuration

```bash
cp .env.example .env.local
```

Configure the required environment variables before starting the application.

### Start Development

```bash
npx expo start
```

### Code Quality

```bash
npm run lint
npx tsc --noEmit
npx expo-doctor
```

## Branching Strategy

- `main` — Production-ready code
- `develop` — Development integration
- `feature/*` — Feature development
- `fix/*` — Bug fixes

## Security

Private API keys are managed exclusively through secure backend environments. Gemini API requests must never expose credentials to the mobile client.

## Project Status

Under active development.

## Copyright

Taravel. All rights reserved.