import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { requireMember } from './lib/access';

// The client reports what became of a parsed command that was not confirmed.
// ('confirmed' is set by the check-out and check-in mutations themselves.)
export const setOutcome = mutation({
  args: {
    utteranceId: v.id('utterances'),
    outcome: v.union(v.literal('clarified'), v.literal('cancelled'), v.literal('failed')),
  },
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx);
    const utterance = await ctx.db.get('utterances', args.utteranceId);
    if (utterance === null || utterance.userId !== viewer._id) return;
    if (utterance.outcome === 'confirmed') return;
    await ctx.db.patch('utterances', args.utteranceId, { outcome: args.outcome });
  },
});
