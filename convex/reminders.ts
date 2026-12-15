import { ConvexError, v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { internalMutation, mutation, type MutationCtx } from './_generated/server';
import { requireAdmin } from './lib/access';

// Every job re-reads the loan first: if it has been returned, the job does nothing.

export const sendDueSoon = internalMutation({
  args: { loanId: v.id('loans') },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get('loans', args.loanId);
    if (loan === null || loan.status !== 'active') return;
    const label = await itemLabel(ctx, loan);
    await markReminder(ctx, loan, 'due_soon');
    await notify(ctx, loan, `${label} is due back within 24 hours.`, 'due soon');
  },
});

export const sendOverdue = internalMutation({
  args: { loanId: v.id('loans') },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get('loans', args.loanId);
    if (loan === null || loan.status !== 'active' || loan.dueAt > Date.now()) return;
    await flagOverdue(ctx, loan);
  },
});

// Hourly safety net: catches overdue loans whose scheduled job never ran
// (for example loans loaded by the seed, which have no jobs).
export const sweepOverdue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const loans = await ctx.db
      .query('loans')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .take(1000);
    let flagged = 0;
    for (const loan of loans) {
      if (loan.dueAt <= now && (await flagOverdue(ctx, loan))) flagged += 1;
    }
    return flagged;
  },
});

export const sendManual = mutation({
  args: { loanId: v.id('loans') },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const loan = await ctx.db.get('loans', args.loanId);
    if (loan === null || loan.status !== 'active') throw new ConvexError('That loan is not open');
    const now = Date.now();
    const label = await itemLabel(ctx, loan);
    await ctx.db.insert('reminders', {
      loanId: loan._id,
      userId: loan.borrowerId,
      kind: 'manual',
      channel: 'in_app',
      scheduledFor: now,
      sentAt: now,
      status: 'sent',
    });
    await ctx.db.insert('notifications', {
      userId: loan.borrowerId,
      message: `Reminder from ${admin.name}: please bring back ${label}.`,
      loanId: loan._id,
      read: false,
      createdAt: now,
    });
    await ctx.db.insert('events', {
      type: 'reminder_sent',
      itemId: loan.itemId,
      loanId: loan._id,
      actorId: admin._id,
      at: now,
      note: 'manual',
    });
  },
});

/** Sends the overdue notice once per loan. Returns false if it was already sent. */
async function flagOverdue(ctx: MutationCtx, loan: Doc<'loans'>): Promise<boolean> {
  const reminders = await ctx.db
    .query('reminders')
    .withIndex('by_loan', (q) => q.eq('loanId', loan._id))
    .take(20);
  if (reminders.some((r) => r.kind === 'overdue' && r.status === 'sent')) return false;

  const label = await itemLabel(ctx, loan);
  await markReminder(ctx, loan, 'overdue');
  await ctx.db.insert('notifications', {
    userId: loan.borrowerId,
    message: `${label} is overdue. Please bring it back.`,
    loanId: loan._id,
    read: false,
    createdAt: Date.now(),
  });
  await ctx.db.insert('events', {
    type: 'overdue',
    itemId: loan.itemId,
    loanId: loan._id,
    actorId: loan.borrowerId,
    at: Date.now(),
  });
  return true;
}

async function notify(ctx: MutationCtx, loan: Doc<'loans'>, message: string, note: string) {
  const now = Date.now();
  await ctx.db.insert('notifications', {
    userId: loan.borrowerId,
    message,
    loanId: loan._id,
    read: false,
    createdAt: now,
  });
  await ctx.db.insert('events', {
    type: 'reminder_sent',
    itemId: loan.itemId,
    loanId: loan._id,
    actorId: loan.borrowerId,
    at: now,
    note,
  });
}

/** Marks the scheduled reminder row of this kind as sent, or records one if none was scheduled. */
async function markReminder(ctx: MutationCtx, loan: Doc<'loans'>, kind: 'due_soon' | 'overdue') {
  const now = Date.now();
  const reminders = await ctx.db
    .query('reminders')
    .withIndex('by_loan', (q) => q.eq('loanId', loan._id))
    .take(20);
  const scheduled = reminders.find((r) => r.kind === kind && r.status === 'scheduled');
  if (scheduled) {
    await ctx.db.patch('reminders', scheduled._id, { status: 'sent', sentAt: now });
  } else {
    await ctx.db.insert('reminders', {
      loanId: loan._id,
      userId: loan.borrowerId,
      kind,
      channel: 'in_app',
      scheduledFor: loan.dueAt,
      sentAt: now,
      status: 'sent',
    });
  }
}

async function itemLabel(ctx: MutationCtx, loan: Doc<'loans'>): Promise<string> {
  const item = await ctx.db.get('items', loan.itemId);
  return item ? `${item.name} (${item.assetTag})` : 'An item you borrowed';
}
