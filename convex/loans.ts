import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { requireMember } from './lib/access';
import { DEFAULT_LOAN_MS } from './lib/time';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const MAX_LOAN_MS = 365 * DAY;

const sourceValidator = v.union(v.literal('voice'), v.literal('text'), v.literal('manual'));

export const checkOut = mutation({
  args: {
    itemIds: v.array(v.id('items')),
    borrowerId: v.optional(v.id('users')),
    destinationLocationId: v.optional(v.id('locations')),
    dueAt: v.optional(v.number()),
    source: sourceValidator,
    utteranceId: v.optional(v.id('utterances')),
  },
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx);
    const now = Date.now();

    const itemIds = [...new Set(args.itemIds)];
    if (itemIds.length === 0) throw new ConvexError('Pick at least one item');

    const borrower = args.borrowerId ? await ctx.db.get('users', args.borrowerId) : viewer;
    if (borrower === null || borrower.role === 'pending') throw new ConvexError('Borrower is not a group member');

    const dueAt = args.dueAt ?? now + DEFAULT_LOAN_MS;
    if (dueAt <= now) throw new ConvexError('The due date must be in the future');
    if (dueAt > now + MAX_LOAN_MS) throw new ConvexError('Loans can be at most one year long');

    if (args.destinationLocationId && (await ctx.db.get('locations', args.destinationLocationId)) === null) {
      throw new ConvexError('Location not found');
    }

    // Validate every item before writing anything, so a bad item fails the whole check-out.
    const items: Doc<'items'>[] = [];
    for (const itemId of itemIds) {
      const item = await ctx.db.get('items', itemId);
      if (item === null) throw new ConvexError('Item not found');
      if (item.status === 'on_loan') {
        const open = await activeLoanForItem(ctx, itemId);
        const holder = open ? await ctx.db.get('users', open.borrowerId) : null;
        throw new ConvexError(`${item.name} (${item.assetTag}) is already on loan to ${holder?.name ?? 'someone'}`);
      }
      if (item.status !== 'available') {
        throw new ConvexError(`${item.name} (${item.assetTag}) is not available (${item.status})`);
      }
      items.push(item);
    }

    const loanIds: Id<'loans'>[] = [];
    for (const item of items) {
      const loanId = await ctx.db.insert('loans', {
        itemId: item._id,
        borrowerId: borrower._id,
        loggedById: viewer._id,
        ...(args.destinationLocationId ? { destinationLocationId: args.destinationLocationId } : {}),
        checkedOutAt: now,
        dueAt,
        status: 'active',
        source: args.source,
        ...(args.utteranceId ? { utteranceId: args.utteranceId } : {}),
      });

      // Reminders: one a day before the due time (if that is still ahead), one at the due time.
      const jobs: { dueJobId?: Id<'_scheduled_functions'>; overdueJobId?: Id<'_scheduled_functions'> } = {};
      const dueSoonAt = dueAt - DAY;
      if (dueSoonAt > now) {
        jobs.dueJobId = await ctx.scheduler.runAt(dueSoonAt, internal.reminders.sendDueSoon, { loanId });
        await ctx.db.insert('reminders', {
          loanId,
          userId: borrower._id,
          kind: 'due_soon',
          channel: 'in_app',
          scheduledFor: dueSoonAt,
          status: 'scheduled',
        });
      }
      jobs.overdueJobId = await ctx.scheduler.runAt(dueAt, internal.reminders.sendOverdue, { loanId });
      await ctx.db.insert('reminders', {
        loanId,
        userId: borrower._id,
        kind: 'overdue',
        channel: 'in_app',
        scheduledFor: dueAt,
        status: 'scheduled',
      });
      await ctx.db.patch('loans', loanId, jobs);

      await ctx.db.patch('items', item._id, {
        status: 'on_loan',
        ...(args.destinationLocationId ? { currentLocationId: args.destinationLocationId } : {}),
      });
      await ctx.db.insert('events', {
        type: 'check_out',
        itemId: item._id,
        loanId,
        actorId: viewer._id,
        at: now,
        ...(borrower._id !== viewer._id ? { note: `for ${borrower.name}` } : {}),
      });
      loanIds.push(loanId);
    }

    await closeUtterance(ctx, viewer._id, args.utteranceId);
    return loanIds;
  },
});

export const checkIn = mutation({
  args: {
    loanIds: v.array(v.id('loans')),
    returnLocationId: v.optional(v.id('locations')),
    conditionOnReturn: v.optional(v.string()),
    utteranceId: v.optional(v.id('utterances')),
  },
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx);
    const now = Date.now();

    const loanIds = [...new Set(args.loanIds)];
    if (loanIds.length === 0) throw new ConvexError('Pick at least one loan');
    if (args.returnLocationId && (await ctx.db.get('locations', args.returnLocationId)) === null) {
      throw new ConvexError('Location not found');
    }

    const loans: Doc<'loans'>[] = [];
    for (const loanId of loanIds) {
      const loan = await ctx.db.get('loans', loanId);
      if (loan === null) throw new ConvexError('Loan not found');
      if (loan.status !== 'active') throw new ConvexError('That loan has already been returned');
      loans.push(loan);
    }

    for (const loan of loans) {
      const item = await ctx.db.get('items', loan.itemId);
      const condition = args.conditionOnReturn?.trim();
      await ctx.db.patch('loans', loan._id, {
        status: 'returned',
        returnedAt: now,
        ...(condition ? { conditionOnReturn: condition } : {}),
      });

      // Stop reminders that have not fired yet.
      for (const jobId of [loan.dueJobId, loan.overdueJobId]) {
        if (jobId === undefined) continue;
        const job = await ctx.db.system.get('_scheduled_functions', jobId);
        if (job !== null && job.state.kind === 'pending') await ctx.scheduler.cancel(jobId);
      }
      const reminders = await ctx.db
        .query('reminders')
        .withIndex('by_loan', (q) => q.eq('loanId', loan._id))
        .take(20);
      for (const reminder of reminders) {
        if (reminder.status === 'scheduled') await ctx.db.patch('reminders', reminder._id, { status: 'cancelled' });
      }

      if (item !== null) {
        await ctx.db.patch('items', item._id, {
          status: 'available',
          currentLocationId: args.returnLocationId ?? item.homeLocationId,
        });
      }
      const borrower = loan.borrowerId !== viewer._id ? await ctx.db.get('users', loan.borrowerId) : null;
      await ctx.db.insert('events', {
        type: 'check_in',
        itemId: loan.itemId,
        loanId: loan._id,
        actorId: viewer._id,
        at: now,
        ...(borrower ? { note: `on behalf of ${borrower.name}` } : {}),
      });
    }

    await closeUtterance(ctx, viewer._id, args.utteranceId);
  },
});

// Every open loan, soonest due first. The client works out which are overdue from the clock.
export const active = query({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);
    const loans = await ctx.db
      .query('loans')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .take(1000);
    const rows = await Promise.all(loans.map((loan) => describeLoan(ctx, loan)));
    return rows.sort((a, b) => a.dueAt - b.dueAt);
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireMember(ctx);
    const loans = await ctx.db
      .query('loans')
      .withIndex('by_borrower_status', (q) => q.eq('borrowerId', viewer._id).eq('status', 'active'))
      .take(500);
    const rows = await Promise.all(loans.map((loan) => describeLoan(ctx, loan)));
    return rows.sort((a, b) => a.dueAt - b.dueAt);
  },
});

export async function activeLoanForItem(ctx: QueryCtx, itemId: Id<'items'>): Promise<Doc<'loans'> | null> {
  const loans = await ctx.db
    .query('loans')
    .withIndex('by_item', (q) => q.eq('itemId', itemId))
    .order('desc')
    .take(20);
  return loans.find((loan) => loan.status === 'active') ?? null;
}

async function describeLoan(ctx: QueryCtx, loan: Doc<'loans'>) {
  const [item, borrower, destination] = await Promise.all([
    ctx.db.get('items', loan.itemId),
    ctx.db.get('users', loan.borrowerId),
    loan.destinationLocationId ? ctx.db.get('locations', loan.destinationLocationId) : null,
  ]);
  return {
    _id: loan._id,
    itemId: loan.itemId,
    itemName: item?.name ?? 'Unknown item',
    assetTag: item?.assetTag ?? '',
    borrowerId: loan.borrowerId,
    borrower: borrower?.name ?? 'Unknown',
    destination: destination?.name ?? null,
    checkedOutAt: loan.checkedOutAt,
    dueAt: loan.dueAt,
    source: loan.source,
  };
}

async function closeUtterance(ctx: MutationCtx, viewerId: Id<'users'>, utteranceId: Id<'utterances'> | undefined) {
  if (utteranceId === undefined) return;
  const utterance = await ctx.db.get('utterances', utteranceId);
  if (utterance !== null && utterance.userId === viewerId) {
    await ctx.db.patch('utterances', utteranceId, { outcome: 'confirmed' });
  }
}
