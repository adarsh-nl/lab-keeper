# Lab Keeper

Say it, and the lab knows. Lab Keeper tracks shared lab hardware: say or type "I'm taking the Jetson Orin and two
RealSense cameras to the Zuidhorst lab until Friday", confirm the card, and everyone's dashboard shows who has what,
where it is and what is overdue. Built for [Convex Build Break](https://buildbreak.sh).

## What it does

- **Voice or text commands.** The browser records a clip, AssemblyAI transcribes it, and a Mastra agent works out
  whether it is a check-out, a return or a question.
- **Confirm before saving.** The app shows the matched items, borrower, destination and due date. If "a RealSense"
  could be four different units, it asks which one instead of guessing.
- **Live dashboard.** Open loans by person, overdue items and recent activity update for everyone without a reload.
- **Questions.** "Who has the LiDAR?", "What's overdue?", "Where is the event camera?"
- **Reminders.** A notification a day before an item is due and another when it is overdue; both are cancelled when
  the item comes back. An hourly sweep catches anything missed.
- **Manual fallback.** Every voice action also has buttons: check out and check in from the inventory or "My loans".
- **Members only.** Sign-in with WorkOS AuthKit. Admins add, edit and retire items, manage locations and members,
  and send reminders.

## Stack

| Part                                              | Used for                                                                       | Where                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------- |
| [Convex](https://convex.dev)                      | Database, queries, mutations, actions, file storage, scheduled functions, cron | `convex/`                               |
| [WorkOS AuthKit](https://workos.com/docs/authkit) | Sign-in                                                                        | `convex/auth.config.ts`, `src/main.tsx` |
| [AssemblyAI](https://www.assemblyai.com)          | Speech-to-text for voice commands                                              | `convex/voice.ts`                       |
| [Mastra](https://mastra.ai)                       | Agent with tools and structured output                                         | `convex/agent.ts`                       |
| [Sentry](https://sentry.io)                       | Browser error monitoring (on when `VITE_SENTRY_DSN` is set)                    | `src/main.tsx`                          |
| React + Vite + Tailwind                           | Frontend                                                                       | `src/`                                  |

## Run it

```sh
npm install
npm run dev
```

`npm run dev` starts `convex dev` and Vite. On first run the Convex CLI asks you to log in and pick a project, sets up
a WorkOS AuthKit environment for the dev deployment and writes `.env.local`.

Then load the demo inventory (placeholder items and placeholder users) and set the keys:

```sh
npx convex run seed:run                    # does nothing if items already exist
npx convex run seed:run '{"reset":true}'   # wipe the app tables and reload

npx convex env set ASSEMBLYAI_API_KEY ...  # voice commands
npx convex env set ANTHROPIC_API_KEY ...   # the Mastra agent (default model: anthropic/claude-haiku-5-5)
```

All variables are listed in `.env.example`. Without `ASSEMBLYAI_API_KEY`, voice input shows a message and typed
commands still work. Without an LLM key, a built-in rule-based parser handles the common phrasings and the app says
so under the transcript.

## Who gets in

- The first real person to sign in becomes the admin (the inventory keeper).
- Everyone after that sees "Ask the inventory keeper for access" until an admin lets them in from the Admin tab.
- Setting `OPEN_ACCESS=true` on the Convex deployment makes every new sign-in a member straight away. Use it for a
  public demo: `npx convex env set OPEN_ACCESS true`.

Access is decided by the WorkOS identity and the role stored in Convex. Every query, mutation and action checks it.

## How a command flows

1. The browser uploads the recording to Convex file storage (`convex/audio.ts`).
2. `voice.processAudio` transcribes it with AssemblyAI and passes the text on. Typed commands start at step 3.
3. `agent.interpret` runs the Mastra agent. Its tools (`searchItems`, `getItem`, `findUser`, `listLocations`,
   `getOpenLoans`, `getCurrentTime`) can only read. It returns what was said: intent, item mentions, borrower,
   destination, due date.
4. The server matches the mentions against the inventory (`convex/lib/match.ts`) and decides whether to ask:
   several matches, not enough available units, an item that is already on loan, or someone else's loan.
5. The client shows the proposal. Only on confirm does `loans.checkOut` or `loans.checkIn` write anything.

## Tests

```sh
npm test         # convex-test + Vitest: access control, loans, reminders, the example commands, agent wiring
npm run lint     # typecheck + eslint
npm run build
```

## Layout

- `convex/schema.ts`: tables and indexes
- `convex/users.ts`, `convex/lib/access.ts`: members and access checks
- `convex/items.ts`, `convex/locations.ts`: inventory
- `convex/loans.ts`, `convex/reminders.ts`, `convex/crons.ts`, `convex/notifications.ts`: loans and reminders
- `convex/agent.ts`, `convex/voice.ts`, `convex/lib/`: commands
- `convex/seed.ts`: demo data
- `src/screens/`, `src/components/`: React app
- `hackathon.md`: Build Break build log
