/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api, internal } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');
const HOUR = 60 * 60 * 1000;

describe('seed.run', () => {
  it('loads the demo inventory, users and loans', async () => {
    const t = convexTest(schema, modules);
    const result = await t.mutation(internal.seed.run, {});
    expect(result).toMatchObject({ seeded: true, locations: 5, users: 3, items: 26, loans: 5 });

    const now = Date.now();
    const { items, loans, events, users } = await t.run(async (ctx) => ({
      items: await ctx.db.query('items').collect(),
      loans: await ctx.db.query('loans').collect(),
      events: await ctx.db.query('events').collect(),
      users: await ctx.db.query('users').collect(),
    }));

    expect(new Set(items.map((item) => item.assetTag)).size).toBe(26);
    expect(users.map((user) => user.name).sort()).toEqual(['Demo Admin', 'Demo Member A', 'Demo Member B']);

    const active = loans.filter((loan) => loan.status === 'active');
    expect(active).toHaveLength(4);
    expect(active.filter((loan) => loan.dueAt < now)).toHaveLength(1);
    expect(active.filter((loan) => loan.dueAt >= now && loan.dueAt - now <= 24 * HOUR)).toHaveLength(1);

    // Every active loan marks its item as on loan, and nothing else is.
    const onLoan = items.filter((item) => item.status === 'on_loan').map((item) => item._id);
    expect(onLoan.sort()).toEqual(active.map((loan) => loan.itemId).sort());

    // The demo script checks these out, so they must start available.
    for (const tag of ['JET-001', 'CAM-001', 'CAM-002', 'CAM-003', 'CAM-004']) {
      expect(items.find((item) => item.assetTag === tag)?.status).toBe('available');
    }

    // One check_out per loan, plus one check_in for the returned loan.
    expect(events.filter((event) => event.type === 'check_out')).toHaveLength(5);
    expect(events.filter((event) => event.type === 'check_in')).toHaveLength(1);
  });

  it('does nothing on a second run, and reloads with reset', async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.run, {});
    expect(await t.mutation(internal.seed.run, {})).toMatchObject({ seeded: false });
    expect(await t.mutation(internal.seed.run, { reset: true })).toMatchObject({ seeded: true });
    expect(await t.run((ctx) => ctx.db.query('items').collect())).toHaveLength(26);
    expect(await t.run((ctx) => ctx.db.query('loans').collect())).toHaveLength(5);
  });
});

describe('items.list', () => {
  it('rejects callers who are not signed in', async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.items.list, {})).rejects.toThrow('Not signed in');
  });

  it('returns holder, location and due date for items on loan', async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.run, {});
    const list = await t.withIdentity({ name: 'Demo Member A' }).query(api.items.list, {});
    expect(list).toHaveLength(26);

    const ouster = list.find((item) => item.assetTag === 'LID-001');
    expect(ouster).toMatchObject({ status: 'on_loan', holder: 'Demo Member B', location: 'Robotics Arena' });
    expect(ouster?.dueAt).toBeGreaterThan(Date.now());

    const orin = list.find((item) => item.assetTag === 'JET-001');
    expect(orin).toMatchObject({ status: 'available', holder: null, location: 'PS Lab Storage', dueAt: null });
  });
});
