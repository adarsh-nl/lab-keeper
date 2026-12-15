import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { requireAdmin, requireMember } from './lib/access';

const statusValidator = v.union(
  v.literal('available'),
  v.literal('on_loan'),
  v.literal('maintenance'),
  v.literal('retired'),
);

// Inventory with each item's current location and, when on loan, who has it and when it is due.
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);

    const items = await ctx.db.query('items').take(1000);
    const locations = await ctx.db.query('locations').take(200);
    const locationNames = new Map(locations.map((location) => [location._id, location.name]));

    const activeLoans = await ctx.db
      .query('loans')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .take(1000);
    const loanByItem = new Map(activeLoans.map((loan) => [loan.itemId, loan]));

    const rows = await Promise.all(
      items.map(async (item) => {
        const loan = loanByItem.get(item._id);
        const borrower = loan ? await ctx.db.get('users', loan.borrowerId) : null;
        return {
          _id: item._id,
          assetTag: item.assetTag,
          name: item.name,
          category: item.category,
          aliases: item.aliases,
          status: item.status,
          location: locationNames.get(item.currentLocationId) ?? null,
          loanId: loan?._id ?? null,
          holderId: loan?.borrowerId ?? null,
          holder: borrower?.name ?? null,
          dueAt: loan?.dueAt ?? null,
        };
      }),
    );
    return rows.sort((a, b) => a.assetTag.localeCompare(b.assetTag));
  },
});

// One item with its loan history, newest first.
export const get = query({
  args: { itemId: v.id('items') },
  handler: async (ctx, args) => {
    await requireMember(ctx);
    const item = await ctx.db.get('items', args.itemId);
    if (item === null) return null;

    const [home, current] = await Promise.all([
      ctx.db.get('locations', item.homeLocationId),
      ctx.db.get('locations', item.currentLocationId),
    ]);
    const loans = await ctx.db
      .query('loans')
      .withIndex('by_item', (q) => q.eq('itemId', args.itemId))
      .order('desc')
      .take(50);
    const history = await Promise.all(
      loans.map(async (loan) => {
        const borrower = await ctx.db.get('users', loan.borrowerId);
        const destination = loan.destinationLocationId
          ? await ctx.db.get('locations', loan.destinationLocationId)
          : null;
        return {
          _id: loan._id,
          borrowerId: loan.borrowerId,
          borrower: borrower?.name ?? 'Unknown',
          destination: destination?.name ?? null,
          checkedOutAt: loan.checkedOutAt,
          dueAt: loan.dueAt,
          returnedAt: loan.returnedAt ?? null,
          status: loan.status,
          source: loan.source,
          conditionOnReturn: loan.conditionOnReturn ?? null,
        };
      }),
    );

    return {
      _id: item._id,
      assetTag: item.assetTag,
      name: item.name,
      category: item.category,
      aliases: item.aliases,
      description: item.description ?? null,
      status: item.status,
      homeLocationId: item.homeLocationId,
      homeLocation: home?.name ?? null,
      currentLocation: current?.name ?? null,
      history,
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    assetTag: v.string(),
    category: v.string(),
    aliases: v.array(v.string()),
    description: v.optional(v.string()),
    homeLocationId: v.id('locations'),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const name = args.name.trim();
    const assetTag = args.assetTag.trim().toUpperCase();
    if (name === '' || assetTag === '') throw new ConvexError('Name and asset tag are required');

    const clash = await ctx.db
      .query('items')
      .withIndex('by_assetTag', (q) => q.eq('assetTag', assetTag))
      .first();
    if (clash !== null) throw new ConvexError(`Asset tag ${assetTag} is already used by ${clash.name}`);
    if ((await ctx.db.get('locations', args.homeLocationId)) === null) throw new ConvexError('Location not found');

    const now = Date.now();
    const itemId = await ctx.db.insert('items', {
      name,
      assetTag,
      category: args.category.trim() || 'Other',
      aliases: cleanAliases(args.aliases),
      ...(args.description?.trim() ? { description: args.description.trim() } : {}),
      homeLocationId: args.homeLocationId,
      currentLocationId: args.homeLocationId,
      status: 'available',
      createdAt: now,
    });
    await ctx.db.insert('events', { type: 'item_added', itemId, actorId: admin._id, at: now });
    return itemId;
  },
});

export const update = mutation({
  args: {
    itemId: v.id('items'),
    name: v.optional(v.string()),
    category: v.optional(v.string()),
    aliases: v.optional(v.array(v.string())),
    description: v.optional(v.string()),
    homeLocationId: v.optional(v.id('locations')),
    // Only 'available' <-> 'maintenance' here; loans and retiring have their own mutations.
    status: v.optional(statusValidator),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const item = await ctx.db.get('items', args.itemId);
    if (item === null) throw new ConvexError('Item not found');

    if (args.status !== undefined && args.status !== item.status) {
      const allowed =
        (item.status === 'available' && args.status === 'maintenance') ||
        (item.status === 'maintenance' && args.status === 'available') ||
        (item.status === 'retired' && args.status === 'available');
      if (!allowed) throw new ConvexError(`Cannot change status from ${item.status} to ${args.status} here`);
    }
    if (args.name !== undefined && args.name.trim() === '') throw new ConvexError('Name is required');

    await ctx.db.patch('items', args.itemId, {
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.category !== undefined ? { category: args.category.trim() || 'Other' } : {}),
      ...(args.aliases !== undefined ? { aliases: cleanAliases(args.aliases) } : {}),
      ...(args.description !== undefined ? { description: args.description.trim() } : {}),
      ...(args.homeLocationId !== undefined ? { homeLocationId: args.homeLocationId } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
    });
    await ctx.db.insert('events', { type: 'item_edited', itemId: args.itemId, actorId: admin._id, at: Date.now() });
  },
});

export const retire = mutation({
  args: { itemId: v.id('items') },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const item = await ctx.db.get('items', args.itemId);
    if (item === null) throw new ConvexError('Item not found');
    if (item.status === 'on_loan') throw new ConvexError('Check the item in before retiring it');
    await ctx.db.patch('items', args.itemId, { status: 'retired' });
    await ctx.db.insert('events', {
      type: 'item_edited',
      itemId: args.itemId,
      actorId: admin._id,
      at: Date.now(),
      note: 'retired',
    });
  },
});

function cleanAliases(aliases: string[]): string[] {
  return [...new Set(aliases.map((alias) => alias.trim().toLowerCase()).filter((alias) => alias !== ''))];
}
