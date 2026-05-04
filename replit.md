# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (bundled, @google/* un-externalized to allow @google/genai bundling)
- **AI**: Gemini 2.5 Flash (via Replit AI Integrations proxy)
- **TTS**: ElevenLabs (`cgSgspJ2msm6clMCkdW9` — Jessica voice, free-tier)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Artifacts

### FRIDAY (`artifacts/friday/`)
- **Type**: React + Vite web app — iPhone-first mobile PWA
- **Preview Path**: `/`
- **Description**: FRIDAY v2.0 — Gen Z AI best friend companion app
- **Features**:
  - Glassmorphism dark purple UI with animated background orbs + grid
  - Gemini 2.5 Flash for AI responses (warm Gen Z FRIDAY personality)
  - Auto-play voice on every FRIDAY message via ElevenLabs (no play button)
  - iOS Safari AudioContext unlock: silent buffer played on first touchstart/click
  - Fallback to Web Speech API if ElevenLabs fails
  - Voice input via Web Speech API (mic button, red pulse while recording)
  - Image upload: reads file as base64, sends to Gemini Vision
  - Auto mode detection: Companion / Therapist / Hype / Study / Assistant badges
  - Streak system (localStorage, fire emoji + count in header)
  - Settings panel (slide-up glassmorphism: voice toggle, clear chat, memory reset)
  - Typing indicator (3 animated dots)
  - Full PWA: manifest.json + sw.js service worker
  - iOS `apple-mobile-web-app-capable` meta tags for fullscreen home screen install
  - `safe-area-inset-bottom` padding for iPhone notch

### API Server (`artifacts/api-server/`)
- **Preview Path**: `/api`
- **Routes**: `/api/healthz`, `/api/anthropic/conversations`, `/api/anthropic/conversations/:id`, `/api/anthropic/conversations/:id/messages`, `/api/voice/speak`
- **AI**: Gemini 2.5 Flash via `@workspace/integrations-gemini-ai` (FRIDAY 2.0 system prompt)
- **Image support**: POST body accepts `imageBase64` + `imageMimeType` for Gemini Vision
- **Note**: Routes are still under `/api/anthropic/` prefix but use Gemini under the hood (no codegen changes needed)
- **build.mjs**: `@google/*` removed from esbuild externals so `@google/genai` gets bundled

## Database Schema

- `conversations` — chat session records (id, title, createdAt)
- `messages` — individual messages (id, conversationId, role, content, createdAt)

## AI Integration

- **Gemini**: Replit AI Integrations proxy — `AI_INTEGRATIONS_GEMINI_BASE_URL`, `AI_INTEGRATIONS_GEMINI_API_KEY`
- **Anthropic**: Still provisioned (`AI_INTEGRATIONS_ANTHROPIC_BASE_URL`) but no longer used
- **ElevenLabs**: `ELEVENLABS_API_KEY` secret, voice route at `POST /api/voice/speak`

## LocalStorage Keys (frontend)

- `friday_streak` — `{ count: number, lastDate: string }` — daily streak tracking
- `friday_voice` — `"true"` / `"false"` — voice enabled preference

## FRIDAY 2.0 Personality

System prompt in `artifacts/api-server/src/routes/anthropic/index.ts`:
- Warm, enthusiastic, energetic Gen Z best friend
- Gen Z language: yo, fr, ngl, lowkey, no cap, bussin, slay, etc.
- Auto mode shifts: Therapist (emotional keywords), Hype (achievements), Study (academic), Assistant (task keywords)
- Never says "As an AI", never breaks character

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
