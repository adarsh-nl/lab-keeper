import { query } from './_generated/server';
import { requireMember } from './lib/access';

// Activity feed, newest first.
export const recent = query({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);
    const events = await ctx.db.query('events').withIndex('by_at').order('desc').take(40);
    return await Promise.all(
      events.map(async (event) => {
        const [item, actor] = await Promise.all([
          event.itemId ? ctx.db.get('items', event.itemId) : null,
          ctx.db.get('users', event.actorId),
        ]);
        return {
          _id: event._id,
          type: event.type,
          at: event.at,
          itemId: event.itemId ?? null,
          itemName: item?.name ?? null,
          assetTag: item?.assetTag ?? null,
          actor: actor?.name ?? 'Unknown',
          note: event.note ?? null,
        };
      }),
    );
  },
});
