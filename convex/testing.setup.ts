/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { internal } from './_generated/api';
import schema from './schema';

export const modules = import.meta.glob('./**/*.ts');

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

/** A test backend loaded with the demo data, plus clients acting as each demo user. */
export async function seeded() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.run, {});
  const as = (key: 'admin' | 'member-a' | 'member-b') =>
    t.withIdentity({ issuer: 'demo', subject: key, tokenIdentifier: `demo|${key}` });
  const data = await t.run(async (ctx) => ({
    items: await ctx.db.query('items').collect(),
    users: await ctx.db.query('users').collect(),
    locations: await ctx.db.query('locations').collect(),
  }));
  const item = (assetTag: string) => data.items.find((i) => i.assetTag === assetTag)!._id;
  const user = (name: string) => data.users.find((u) => u.name === name)!._id;
  const location = (name: string) => data.locations.find((l) => l.name === name)!._id;
  return { t, admin: as('admin'), memberA: as('member-a'), memberB: as('member-b'), item, user, location };
}
