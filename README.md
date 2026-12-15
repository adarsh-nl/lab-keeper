# Lab Keeper

A tracker for shared lab hardware: who has what, where it is, and when it is due back. Built for
[Convex Build Break](https://buildbreak.sh).

Status: early scaffold. Sign-in, the data model, a demo inventory and a live inventory table are in place.
Voice check-out, the agent, reminders and the dashboard are not built yet.

## Stack so far

- [Convex](https://convex.dev) for the database, server functions and live queries
- React + Vite + Tailwind for the frontend
- [WorkOS AuthKit](https://workos.com/docs/authkit) for sign-in

## Run it

```sh
npm install
npm run dev
```

`npm run dev` starts `convex dev` and Vite. On first run the Convex CLI asks you to log in and pick a project,
then sets up a WorkOS AuthKit environment for the dev deployment and writes `.env.local`
(see `convex.json` and `.env.example`).

Load the demo inventory (placeholder items and placeholder users):

```sh
npx convex run seed:run                   # does nothing if items already exist
npx convex run seed:run '{"reset":true}'  # wipe the app tables and reload
```

## Layout

- `convex/schema.ts`: tables and indexes
- `convex/seed.ts`: demo data
- `convex/items.ts`: inventory query
- `convex/auth.config.ts`: WorkOS JWT validation
- `src/`: React app
- `hackathon.md`: Build Break build log
