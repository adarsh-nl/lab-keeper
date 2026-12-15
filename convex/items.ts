import { query } from './_generated/server';

// Inventory with each item's current location and, when on loan, who has it and when it is due.
export const list = query({
  args: {},
  handler: async (ctx) => {
    if ((await ctx.auth.getUserIdentity()) === null) {
      throw new Error('Not signed in');
    }

    const items = await ctx.db.query('items').take(500);
    const locations = await ctx.db.query('locations').take(200);
    const locationNames = new Map(locations.map((location) => [location._id, location.name]));

    const activeLoans = await ctx.db
      .query('loans')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .take(500);
    const loanByItem = new Map(activeLoans.map((loan) => [loan.itemId, loan]));

    return await Promise.all(
      items.map(async (item) => {
        const loan = loanByItem.get(item._id);
        const borrower = loan ? await ctx.db.get('users', loan.borrowerId) : null;
        return {
          _id: item._id,
          assetTag: item.assetTag,
          name: item.name,
          category: item.category,
          status: item.status,
          location: locationNames.get(item.currentLocationId) ?? null,
          holder: borrower?.name ?? null,
          dueAt: loan?.dueAt ?? null,
        };
      }),
    );
  },
});
