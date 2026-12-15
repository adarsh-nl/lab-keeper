'use node';

import type { Agent } from '@mastra/core/agent';
import { ConvexError, v } from 'convex/values';
import { z } from 'zod';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { action, type ActionCtx } from './_generated/server';
import {
  answerQuery,
  buildProposal,
  ruleExtract,
  type Extraction,
  type Proposal,
  type Snapshot,
} from './lib/interpret';
import { bestMatches, matchItems, type ItemInfo } from './lib/match';
import { DEFAULT_LOAN_MS, describeNow, formatDue, parseDue } from './lib/time';

// The model is a Mastra "provider/model" id. Change it with the LLM_MODEL
// environment variable on the Convex deployment; set the matching provider key.
const DEFAULT_MODEL = 'anthropic/claude-haiku-5-5';
const PROVIDER_KEYS: Record<string, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
};

const INSTRUCTIONS = `You are Lab Keeper, an assistant for a shared research lab's hardware inventory.

Classify the speaker's message as check_out (they are taking gear), check_in (they are bringing gear back), query (they are asking about gear, people or loans) or unknown.

Use the tools to look up items, people, locations, open loans and the current time. Never invent items, people or locations that the tools do not return.

For check_out and check_in, fill the fields:
- items: one entry per thing mentioned. "spoken" is the words the speaker used for it, without the quantity ("RealSense cameras", "the Orin"). "quantity" is how many (default 1). If the words match several inventory records, do NOT choose between them: keep the speaker's words and the app will ask.
- allMine: true only when the speaker returns everything they have on loan.
- borrower: the name of the person borrowing when it is someone other than the speaker, otherwise null.
- destination: where the gear is going (check_out) or being returned to (check_in), as spoken, otherwise null.
- dueAt: when it is due back, resolved against the current Europe/Amsterdam time, as YYYY-MM-DD (or YYYY-MM-DDTHH:mm when a time was said). Null when no due date was said. dueText: the speaker's words for it ("until Friday").

For query, answer briefly in queryAnswer using tool results only: name the item with its asset tag, who has it, where it is and when it is due. Leave the other fields empty.

For unknown, leave everything empty.

Return only the structured object.`;

const ExtractionSchema = z.object({
  intent: z.enum(['check_out', 'check_in', 'query', 'unknown']),
  items: z.array(
    z.object({
      spoken: z.string().describe('The words the speaker used for the item, without the quantity'),
      quantity: z.number().int().min(1),
    }),
  ),
  allMine: z.boolean().describe('True when the speaker returns everything they borrowed'),
  borrower: z.string().nullable().describe('Borrower name if not the speaker, else null'),
  destination: z.string().nullable(),
  dueAt: z.string().nullable().describe('YYYY-MM-DD or YYYY-MM-DDTHH:mm in Europe/Amsterdam, or null'),
  dueText: z.string().nullable(),
  queryAnswer: z.string().nullable().describe('Short answer, only for intent = query'),
});

export type InterpretResult = {
  utteranceId: Id<'utterances'>;
  transcript: string;
  /** 'mastra' when the agent parsed the command, 'rules' when the built-in fallback did. */
  engine: 'mastra' | 'rules';
  engineNote: string | null;
  proposal: Proposal;
};

// Text command -> proposal. Nothing is written to the inventory here: the user
// confirms the proposal, and loans.checkOut / loans.checkIn do the write.
export const interpret = action({
  args: { text: v.string() },
  handler: async (ctx, args): Promise<InterpretResult> => {
    return await runInterpret(ctx, { text: args.text, inputMode: 'text' });
  },
});

export async function runInterpret(
  ctx: ActionCtx,
  input: { text: string; inputMode: 'voice' | 'text'; audioStorageId?: Id<'_storage'> },
): Promise<InterpretResult> {
  const text = input.text.trim();
  if (text === '') throw new ConvexError('Say or type a command first');
  if (text.length > 1000) throw new ConvexError('That command is too long');

  const snapshot: Snapshot = await ctx.runQuery(internal.agentData.snapshot, {});

  const model = process.env.LLM_MODEL || DEFAULT_MODEL;
  const keyName = PROVIDER_KEYS[model.split('/')[0]];
  let engine: InterpretResult['engine'] = 'rules';
  let engineNote: string | null = null;
  let extraction: Extraction;

  if (keyName && !process.env[keyName]) {
    engineNote = `${keyName} is not set on the Convex deployment, so the built-in parser handled this instead of the AI agent.`;
    extraction = ruleExtract(text, snapshot);
  } else {
    try {
      extraction = await runAgent(text, snapshot, model);
      engine = 'mastra';
      if (extraction.intent === 'query' && !extraction.queryAnswer?.trim()) {
        extraction.queryAnswer = answerQuery(text, snapshot);
      }
    } catch (error) {
      console.error('Mastra agent failed; falling back to the rule-based parser', error);
      engineNote = 'The AI agent could not be reached, so the built-in parser handled this.';
      extraction = ruleExtract(text, snapshot);
    }
  }

  const dueAtMs = parseDue(extraction.dueAt, snapshot.now);
  const proposal = buildProposal(extraction, snapshot, dueAtMs, DEFAULT_LOAN_MS);

  const utteranceId: Id<'utterances'> = await ctx.runMutation(internal.agentData.recordUtterance, {
    transcript: text,
    inputMode: input.inputMode,
    audioStorageId: input.audioStorageId,
    intent: proposal.intent,
    parsed: { engine, model: engine === 'mastra' ? model : null, extraction, proposal },
  });

  return { utteranceId, transcript: text, engine, engineNote, proposal };
}

type AgentModel = ConstructorParameters<typeof Agent>[0]['model'];

/** Runs the Mastra agent. Its tools read the snapshot; it cannot write anything. */
export async function runAgent(text: string, snapshot: Snapshot, model: AgentModel): Promise<Extraction> {
  // Loaded on demand so the rest of the app does not depend on Mastra starting up.
  const [{ Agent }, { createTool }] = await Promise.all([import('@mastra/core/agent'), import('@mastra/core/tools')]);

  const describeItem = (item: ItemInfo) => ({
    name: item.name,
    assetTag: item.assetTag,
    aliases: item.aliases,
    category: item.category,
    status: item.status,
    location: item.location,
    holder: item.holder,
    due: item.dueAt === null ? null : formatDue(item.dueAt),
    overdue: item.dueAt !== null && item.dueAt < snapshot.now,
  });
  const inventory = snapshot.items.filter((item) => item.status !== 'retired');

  const tools = {
    searchItems: createTool({
      id: 'search-items',
      description:
        'Search the inventory by name, alias or asset tag. Returns every matching item with its status, location and current holder.',
      inputSchema: z.object({ text: z.string(), category: z.string().optional() }),
      execute: async ({ text: query, category }) => {
        const pool = category
          ? inventory.filter((item) => item.category.toLowerCase() === category.toLowerCase())
          : inventory;
        return { items: matchItems(query, pool).map(({ item }) => describeItem(item)) };
      },
    }),
    getItem: createTool({
      id: 'get-item',
      description: 'Details and current loan of one item, by asset tag (for example JET-001).',
      inputSchema: z.object({ assetTag: z.string() }),
      execute: async ({ assetTag }) => {
        const item = inventory.find((i) => i.assetTag.toLowerCase() === assetTag.trim().toLowerCase());
        return { item: item ? describeItem(item) : null };
      },
    }),
    findUser: createTool({
      id: 'find-user',
      description: 'Find group members by name.',
      inputSchema: z.object({ name: z.string() }),
      execute: async ({ name }) => ({
        users: bestMatches(name, snapshot.users, (user) => [user.name]).map(({ thing }) => ({ name: thing.name })),
      }),
    }),
    listLocations: createTool({
      id: 'list-locations',
      description: 'All lab locations with their aliases.',
      inputSchema: z.object({}),
      execute: async () => ({
        locations: snapshot.locations.map((location) => ({ name: location.name, aliases: location.aliases ?? [] })),
      }),
    }),
    getOpenLoans: createTool({
      id: 'get-open-loans',
      description:
        'Items currently on loan, optionally only those held by one person, only one item, or only overdue ones. Use holderName "me" for the speaker.',
      inputSchema: z.object({
        holderName: z.string().optional(),
        assetTag: z.string().optional(),
        overdueOnly: z.boolean().optional(),
      }),
      execute: async ({ holderName, assetTag, overdueOnly }) => {
        let loans = inventory.filter((item) => item.status === 'on_loan');
        if (holderName) {
          const wanted = holderName.trim().toLowerCase();
          loans =
            wanted === 'me'
              ? loans.filter((item) => item.holderId === snapshot.viewer._id)
              : loans.filter((item) => (item.holder ?? '').toLowerCase().includes(wanted));
        }
        if (assetTag) loans = loans.filter((item) => item.assetTag.toLowerCase() === assetTag.trim().toLowerCase());
        if (overdueOnly) loans = loans.filter((item) => item.dueAt !== null && item.dueAt < snapshot.now);
        return { loans: loans.map(describeItem) };
      },
    }),
    getCurrentTime: createTool({
      id: 'get-current-time',
      description: 'Current date, weekday and time in Europe/Amsterdam.',
      inputSchema: z.object({}),
      execute: async () => describeNow(snapshot.now),
    }),
  };

  const agent = new Agent({ id: 'lab-keeper', name: 'Lab Keeper', instructions: INSTRUCTIONS, model, tools });

  const now = describeNow(snapshot.now);
  const result = await agent.generate(
    `Current time in Europe/Amsterdam: ${now.weekday} ${now.date} ${now.time}.\nSpeaker: ${snapshot.viewer.name}.\nMessage: ${JSON.stringify(text)}`,
    { maxSteps: 6, structuredOutput: { schema: ExtractionSchema, jsonPromptInjection: 'auto' } },
  );
  return ExtractionSchema.parse(result.object);
}
