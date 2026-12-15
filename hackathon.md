# Hackathon log

- **Project:** Lab Keeper
- **Event:** Build Break
- **What it does:** Tracks shared lab hardware by voice or text: check gear out and in with one sentence, and see live who has what, where it is and what is overdue.
- **Live app:** not deployed
- **Repo:** https://github.com/adarsh-nl/lab-keeper
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, workos, mastra, assemblyai, sentry
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, actions, crons, scheduled functions, file storage, realtime queries
- **Auth:** WorkOS
- **AI models:** anthropic/claude-haiku-5-5 (default in `convex/agent.ts`, changeable with `LLM_MODEL`)
- **Started:** 2026-12-15T00:57:31Z
- **Last updated:** 2026-12-15T01:51:53Z

## Partner evidence

- **Convex:** schema, queries, mutations, actions, scheduled reminders, hourly cron, audio file storage (`convex/schema.ts`, `convex/loans.ts`, `convex/reminders.ts`, `convex/crons.ts`, `convex/audio.ts`)
- **WorkOS:** AuthKit sign-in, with Convex validating WorkOS JWTs (`convex/auth.config.ts`, `src/main.tsx`, `src/ConvexProviderWithAuthKit.tsx`)
- **Mastra:** agent with six read-only tools and structured output that parses commands and answers questions (`convex/agent.ts`, `convex/mastra.test.ts`)
- **AssemblyAI:** transcribes recorded voice commands in a Convex action (`convex/voice.ts`)
- **Sentry:** browser error capture, on only when `VITE_SENTRY_DSN` is set (`src/main.tsx`, `src/ErrorBoundary.tsx`)

## Log

### 2026-12-15 - 14c57d2
Signed-in users see a live inventory table with each item's status, location, holder and due date
(`src/App.tsx`, `convex/items.ts`). Added the data model for users, locations, items, loans, events,
reminders, notifications and utterances, with indexes and a name search index (`convex/schema.ts`).
A seed mutation loads placeholder demo data: 26 items, 5 locations, 3 demo users and 5 loans, one of
them overdue (`convex/seed.ts`). Sign-in is WorkOS AuthKit (`convex/auth.config.ts`, `src/main.tsx`).
Not yet run against a Convex deployment; the seed and query are covered by `convex/seed.test.ts`.

### 2026-12-15 - 64b6e9a
Members can check items out and in; an item already on loan cannot be checked out again
(`convex/loans.ts`). Each loan schedules a due-soon and an overdue notification, cancelled on return,
with an hourly cron as a safety net (`convex/reminders.ts`, `convex/crons.ts`). Commands are parsed by a
Mastra agent with read-only tools and structured output, with a rule-based fallback when no model key
is set; the server then matches items and asks when a mention is ambiguous (`convex/agent.ts`,
`convex/lib/match.ts`, `convex/lib/interpret.ts`). Voice clips are stored in Convex file storage and
transcribed with AssemblyAI (`convex/audio.ts`, `convex/voice.ts`). First sign-in becomes admin and
later ones wait for approval (`convex/users.ts`). Tested with convex-test; the AssemblyAI and model
calls have not been run with real keys yet.

### 2026-12-15 - 6e4a789
Added the app screens: push-to-talk and typed commands with a confirmation card and clarification
choices (`src/screens/Command.tsx`), a live dashboard with overdue items, loans by person and an
activity feed (`src/screens/Dashboard.tsx`), searchable inventory with item history and manual
check-out and check-in (`src/screens/Inventory.tsx`, `src/components/ItemSheet.tsx`), my loans,
notifications and an admin screen for members, reminders, items and locations
(`src/screens/Admin.tsx`). Sentry captures browser errors when a DSN is configured (`src/main.tsx`).
