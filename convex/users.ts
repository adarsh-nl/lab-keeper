import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { getViewer, requireAdmin, requireMember } from './lib/access';

const DEMO_PREFIX = 'demo|';

// Called by the client right after sign-in. Creates the user's row on first
// sign-in and keeps the display name and email fresh after that.
//
// Access rules:
// - the first real person to sign in becomes the admin (inventory keeper);
// - after that, new people are 'pending' until an admin lets them in,
//   unless the deployment sets OPEN_ACCESS=true (used for the public demo).
//
// `name` and `email` come from the client when the WorkOS token does not carry
// them. They are display-only: access is decided by the token identity and the
// role stored here, never by the email.
export const store = mutation({
  args: { name: v.optional(v.string()), email: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new ConvexError('Not signed in');

    const existing = await getViewer(ctx);
    // An empty value never overwrites one we already have.
    const name = (identity.name ?? args.name ?? '').trim() || existing?.name || 'New member';
    const email = (identity.email ?? args.email ?? '').trim() || existing?.email || '';

    if (existing !== null) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch('users', existing._id, { name, email });
      }
      return existing.role;
    }

    const everyone = await ctx.db.query('users').take(1000);
    const hasRealAdmin = everyone.some((u) => u.role === 'admin' && !u.tokenIdentifier.startsWith(DEMO_PREFIX));
    const role = !hasRealAdmin ? 'admin' : process.env.OPEN_ACCESS === 'true' ? 'member' : 'pending';

    await ctx.db.insert('users', {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role,
      createdAt: Date.now(),
    });
    return role;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (viewer === null) return null;
    return { _id: viewer._id, name: viewer.name, email: viewer.email, role: viewer.role };
  },
});

// Members see who is in the group (for "check out for someone else"). Email
// addresses and pending sign-ups are for admins only.
export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireMember(ctx);
    const isAdmin = viewer.role === 'admin';
    const users = await ctx.db.query('users').take(1000);
    return users
      .filter((u) => isAdmin || u.role !== 'pending')
      .map((u) => ({ _id: u._id, name: u.name, role: u.role, email: isAdmin ? u.email : null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const setRole = mutation({
  args: { userId: v.id('users'), role: v.union(v.literal('pending'), v.literal('member'), v.literal('admin')) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (args.userId === admin._id) throw new ConvexError('You cannot change your own role');
    const user = await ctx.db.get('users', args.userId);
    if (user === null) throw new ConvexError('User not found');
    await ctx.db.patch('users', args.userId, { role: args.role });
  },
});
