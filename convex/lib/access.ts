import { ConvexError } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

type Ctx = QueryCtx | MutationCtx;

/** The signed-in user's row, or null if they are not signed in or not stored yet. */
export async function getViewer(ctx: Ctx): Promise<Doc<'users'> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  return await ctx.db
    .query('users')
    .withIndex('by_token', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
    .unique();
}

/** Group members (and admins) only. Everything that reads or writes lab data goes through this. */
export async function requireMember(ctx: Ctx): Promise<Doc<'users'>> {
  const viewer = await getViewer(ctx);
  if (viewer === null) throw new ConvexError('Not signed in');
  if (viewer.role === 'pending') throw new ConvexError('Ask the inventory keeper for access');
  return viewer;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<'users'>> {
  const viewer = await requireMember(ctx);
  if (viewer.role !== 'admin') throw new ConvexError('Admins only');
  return viewer;
}
