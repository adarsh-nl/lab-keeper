import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from './_generated/api';
import { DAY, seeded } from './testing.setup';

afterEach(() => vi.useRealTimers());

describe('check-out and check-in', () => {
  it('checks items out, updates status and location, and logs events', async () => {
    const { memberA, memberB, item, location } = await seeded();
    const dueAt = Date.now() + 3 * DAY;
    const loanIds = await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-001'), item('CAM-003')],
      destinationLocationId: location('Zuidhorst Lab'),
      dueAt,
      source: 'manual',
    });
    expect(loanIds).toHaveLength(2);

    // Anyone in the group sees it.
    const list = await memberB.query(api.items.list, {});
    expect(list.find((i) => i.assetTag === 'JET-001')).toMatchObject({
      status: 'on_loan',
      holder: 'Demo Member A',
      location: 'Zuidhorst Lab',
      dueAt,
    });
    expect((await memberA.query(api.loans.mine, {})).map((l) => l.assetTag)).toContain('CAM-003');

    const feed = await memberB.query(api.events.recent, {});
    expect(feed.slice(0, 2).map((e) => e.type)).toEqual(['check_out', 'check_out']);
    expect(feed[0].actor).toBe('Demo Member A');
  });

  it('uses a 7-day loan when no due date is given', async () => {
    const { memberA, item } = await seeded();
    const before = Date.now();
    await memberA.mutation(api.loans.checkOut, { itemIds: [item('JET-001')], source: 'manual' });
    const [loan] = (await memberA.query(api.loans.mine, {})).filter((l) => l.assetTag === 'JET-001');
    expect(loan.dueAt - before).toBeGreaterThanOrEqual(7 * DAY);
    expect(loan.dueAt - before).toBeLessThan(7 * DAY + 5000);
  });

  it('refuses to check out an item that is already on loan, and changes nothing', async () => {
    const { memberA, item } = await seeded();
    // LID-001 is on loan to Demo Member B in the seed.
    await expect(
      memberA.mutation(api.loans.checkOut, { itemIds: [item('JET-001'), item('LID-001')], source: 'manual' }),
    ).rejects.toThrow('already on loan to Demo Member B');
    const list = await memberA.query(api.items.list, {});
    expect(list.find((i) => i.assetTag === 'JET-001')?.status).toBe('available');
  });

  it('rejects a due date in the past', async () => {
    const { memberA, item } = await seeded();
    await expect(
      memberA.mutation(api.loans.checkOut, { itemIds: [item('JET-001')], dueAt: Date.now() - 1000, source: 'manual' }),
    ).rejects.toThrow('future');
  });

  it('lets a member log a loan for someone else', async () => {
    const { memberA, memberB, item, user } = await seeded();
    await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-003')],
      borrowerId: user('Demo Member B'),
      source: 'text',
    });
    expect((await memberB.query(api.loans.mine, {})).map((l) => l.assetTag)).toContain('JET-003');
    expect((await memberA.query(api.events.recent, {}))[0]).toMatchObject({
      type: 'check_out',
      note: 'for Demo Member B',
    });
  });

  it('checks an item back in to its home location and shows the loan in its history', async () => {
    const { memberA, item, location } = await seeded();
    const [loanId] = await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-001')],
      destinationLocationId: location('Carré Lab'),
      source: 'manual',
    });
    await memberA.mutation(api.loans.checkIn, { loanIds: [loanId], conditionOnReturn: 'fan is noisy' });

    const detail = await memberA.query(api.items.get, { itemId: item('JET-001') });
    expect(detail).toMatchObject({ status: 'available', currentLocation: 'PS Lab Storage' });
    expect(detail?.history[0]).toMatchObject({
      status: 'returned',
      borrower: 'Demo Member A',
      conditionOnReturn: 'fan is noisy',
    });

    await expect(memberA.mutation(api.loans.checkIn, { loanIds: [loanId] })).rejects.toThrow('already been returned');
  });
});

describe('reminders', () => {
  it('sends a due-soon reminder a day before and an overdue notice at the due time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
    const { t, memberA, item } = await seeded();
    await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-001')],
      dueAt: Date.now() + 3 * DAY,
      source: 'manual',
    });
    // The seed already gave Demo Member A one overdue loan; no notice has been sent for it yet.
    expect(await memberA.query(api.notifications.mine, {})).toHaveLength(0);

    vi.advanceTimersByTime(2 * DAY + 60_000);
    await t.finishInProgressScheduledFunctions();
    let mine = await memberA.query(api.notifications.mine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ read: false });
    expect(mine[0].message).toContain('NVIDIA Jetson AGX Orin Developer Kit (JET-001) is due back within 24 hours');

    vi.advanceTimersByTime(DAY);
    await t.finishInProgressScheduledFunctions();
    mine = await memberA.query(api.notifications.mine, {});
    expect(mine).toHaveLength(2);
    expect(mine[0].message).toContain('(JET-001) is overdue');
    expect((await memberA.query(api.events.recent, {}))[0]).toMatchObject({ type: 'overdue', assetTag: 'JET-001' });

    await memberA.mutation(api.notifications.markAllRead, {});
    expect((await memberA.query(api.notifications.mine, {})).every((n) => n.read)).toBe(true);
  });

  it('cancels pending reminders when the item comes back', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
    const { t, memberA, item } = await seeded();
    const [loanId] = await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-001')],
      dueAt: Date.now() + 3 * DAY,
      source: 'manual',
    });
    await memberA.mutation(api.loans.checkIn, { loanIds: [loanId] });

    const { reminders, jobs } = await t.run(async (ctx) => ({
      reminders: await ctx.db
        .query('reminders')
        .withIndex('by_loan', (q) => q.eq('loanId', loanId))
        .collect(),
      jobs: await ctx.db.system.query('_scheduled_functions').collect(),
    }));
    expect(reminders.map((r) => r.status)).toEqual(['cancelled', 'cancelled']);
    expect(jobs.map((j) => j.state.kind)).toEqual(['canceled', 'canceled']);

    vi.advanceTimersByTime(5 * DAY);
    await t.finishInProgressScheduledFunctions();
    expect(await memberA.query(api.notifications.mine, {})).toHaveLength(0);
  });

  it('catches overdue loans without a scheduled job in the hourly sweep, once', async () => {
    const { t, memberA, memberB } = await seeded();
    // JET-004 is seeded overdue for Demo Member A, with no scheduled job.
    expect(await t.mutation(internal.reminders.sweepOverdue, {})).toBe(1);
    expect(await t.mutation(internal.reminders.sweepOverdue, {})).toBe(0);
    const mine = await memberA.query(api.notifications.mine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0].message).toContain('NVIDIA Jetson Xavier NX (JET-004) is overdue');
    expect(await memberB.query(api.notifications.mine, {})).toHaveLength(0);
  });

  it('lets an admin send a manual reminder', async () => {
    const { admin, memberA, memberB } = await seeded();
    const loan = (await admin.query(api.loans.active, {})).find((l) => l.assetTag === 'LID-001')!;
    await expect(memberA.mutation(api.reminders.sendManual, { loanId: loan._id })).rejects.toThrow('Admins only');
    await admin.mutation(api.reminders.sendManual, { loanId: loan._id });
    const inbox = await memberB.query(api.notifications.mine, {});
    expect(inbox[0].message).toBe('Reminder from Demo Admin: please bring back Ouster OS1 LiDAR (LID-001).');
  });
});
