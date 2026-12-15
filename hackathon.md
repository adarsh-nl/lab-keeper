# Hackathon log

- **Project:** Lab Keeper
- **Event:** Build Break
- **What it does:** Tracks shared lab hardware: who has each item, where it is and when it is due back.
- **Live app:** not deployed
- **Repo:** https://github.com/adarsh-nl/lab-keeper
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, workos
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, realtime queries
- **Auth:** WorkOS
- **AI models:** none
- **Started:** 2026-12-15T00:57:31Z
- **Last updated:** 2026-12-15T00:57:31Z

## Partner evidence

- **Convex:** schema, indexes, search index, inventory query, seed mutation (`convex/schema.ts`, `convex/items.ts`, `convex/seed.ts`)
- **WorkOS:** AuthKit sign-in, with Convex validating WorkOS JWTs (`convex/auth.config.ts`, `src/main.tsx`, `src/ConvexProviderWithAuthKit.tsx`)

## Log

### 2026-12-15 - 14c57d2
Signed-in users see a live inventory table with each item's status, location, holder and due date
(`src/App.tsx`, `convex/items.ts`). Added the data model for users, locations, items, loans, events,
reminders, notifications and utterances, with indexes and a name search index (`convex/schema.ts`).
A seed mutation loads placeholder demo data: 26 items, 5 locations, 3 demo users and 5 loans, one of
them overdue (`convex/seed.ts`). Sign-in is WorkOS AuthKit (`convex/auth.config.ts`, `src/main.tsx`).
Not yet run against a Convex deployment; the seed and query are covered by `convex/seed.test.ts`.
