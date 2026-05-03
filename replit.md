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
- **Build**: esbuild (CJS bundle)
- **AI**: Anthropic Claude (via Replit AI Integrations proxy)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Artifacts

### FRIDAY (`artifacts/friday/`)
- **Type**: React + Vite web app (iPhone-first mobile PWA)
- **Preview Path**: `/`
- **Description**: Gen Z AI companion chat app powered by Claude AI via Anthropic integration
- **Features**:
  - Glassmorphism dark UI with purple/indigo palette
  - Real-time streaming responses (SSE)
  - Persistent chat history via PostgreSQL
  - FRIDAY personality — a 21-year-old Gen Z AI companion
  - iPhone-first layout (max 430px wide), centered on desktop

### API Server (`artifacts/api-server/`)
- **Preview Path**: `/api`
- **Routes**: `/api/healthz`, `/api/anthropic/conversations`, `/api/anthropic/conversations/:id/messages`
- **AI**: Claude Haiku (claude-haiku-4-5) with FRIDAY system prompt

## Database Schema

- `conversations` — chat session records (id, title, createdAt)
- `messages` — individual messages (id, conversationId, role, content, createdAt)

## AI Integration

Uses Replit AI Integrations for Anthropic access (no API key required).
Environment variables auto-set: `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`, `AI_INTEGRATIONS_ANTHROPIC_API_KEY`

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
