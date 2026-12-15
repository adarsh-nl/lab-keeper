import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { requireAdmin, requireMember } from './lib/access';

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);
    const locations = await ctx.db.query('locations').take(200);
    return locations
      .map((l) => ({ _id: l._id, name: l.name, aliases: l.aliases, building: l.building ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const create = mutation({
  args: { name: v.string(), aliases: v.array(v.string()), building: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const name = args.name.trim();
    if (name === '') throw new ConvexError('Name is required');
    const clash = await ctx.db
      .query('locations')
      .withIndex('by_name', (q) => q.eq('name', name))
      .first();
    if (clash !== null) throw new ConvexError(`${name} already exists`);
    return await ctx.db.insert('locations', {
      name,
      aliases: clean(args.aliases),
      ...(args.building?.trim() ? { building: args.building.trim() } : {}),
    });
  },
});

export const update = mutation({
  args: { locationId: v.id('locations'), name: v.string(), aliases: v.array(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const name = args.name.trim();
    if (name === '') throw new ConvexError('Name is required');
    if ((await ctx.db.get('locations', args.locationId)) === null) throw new ConvexError('Location not found');
    await ctx.db.patch('locations', args.locationId, { name, aliases: clean(args.aliases) });
  },
});

function clean(aliases: string[]): string[] {
  return [...new Set(aliases.map((alias) => alias.trim().toLowerCase()).filter((alias) => alias !== ''))];
}
