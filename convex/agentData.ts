import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { requireMember } from './lib/access';
import type { Snapshot } from './lib/interpret';

// Everything the agent needs to resolve a command, read in one consistent query.
// A lab inventory is small (hundreds of items), so one snapshot per command is
// cheaper and simpler than a query per tool call.
export const snapshot = internalQuery({
  args: {},
  handler: async (ctx): Promise<Snapshot> => {
    const viewer = await requireMember(ctx);

    const [items, locations, users, activeLoans] = await Promise.all([
      ctx.db.query('items').take(1000),
      ctx.db.query('locations').take(200),
      ctx.db.query('users').take(1000),
      ctx.db
        .query('loans')
        .withIndex('by_status', (q) => q.eq('status', 'active'))
        .take(1000),
    ]);
    const locationNames = new Map(locations.map((l) => [l._id, l.name]));
    const userNames = new Map(users.map((u) => [u._id, u.name]));
    const loanByItem = new Map(activeLoans.map((loan) => [loan.itemId, loan]));

    return {
      viewer: { _id: viewer._id, name: viewer.name },
      now: Date.now(),
      locations: locations.map((l) => ({ _id: l._id, name: l.name, aliases: l.aliases })),
      users: users.filter((u) => u.role !== 'pending').map((u) => ({ _id: u._id, name: u.name })),
      items: items.map((item) => {
        const loan = loanByItem.get(item._id);
        return {
          _id: item._id,
          name: item.name,
          assetTag: item.assetTag,
          aliases: item.aliases,
          category: item.category,
          status: item.status,
          location: locationNames.get(item.currentLocationId) ?? null,
          loanId: loan?._id ?? null,
          holderId: loan?.borrowerId ?? null,
          holder: loan ? (userNames.get(loan.borrowerId) ?? null) : null,
          dueAt: loan?.dueAt ?? null,
        };
      }),
    };
  },
});

// Cheap access check for actions, before they spend money on a transcription.
export const requireAccess = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);
    return null;
  },
});

export const recordUtterance = internalMutation({
  args: {
    transcript: v.string(),
    inputMode: v.union(v.literal('voice'), v.literal('text')),
    audioStorageId: v.optional(v.id('_storage')),
    intent: v.union(v.literal('check_out'), v.literal('check_in'), v.literal('query'), v.literal('unknown')),
    parsed: v.any(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx);
    return await ctx.db.insert('utterances', {
      userId: viewer._id,
      transcript: args.transcript,
      inputMode: args.inputMode,
      ...(args.audioStorageId ? { audioStorageId: args.audioStorageId } : {}),
      intent: args.intent,
      parsed: args.parsed,
      createdAt: Date.now(),
    });
  },
});
