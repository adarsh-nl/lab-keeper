import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { requireMember } from './lib/access';

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireMember(ctx);
    const notifications = await ctx.db
      .query('notifications')
      .withIndex('by_user', (q) => q.eq('userId', viewer._id))
      .order('desc')
      .take(30);
    return notifications.map((n) => ({ _id: n._id, message: n.message, read: n.read, createdAt: n.createdAt }));
  },
});

export const markRead = mutation({
  args: { notificationId: v.id('notifications') },
  handler: async (ctx, args) => {
    const viewer = await requireMember(ctx);
    const notification = await ctx.db.get('notifications', args.notificationId);
    if (notification === null || notification.userId !== viewer._id) throw new ConvexError('Notification not found');
    await ctx.db.patch('notifications', args.notificationId, { read: true });
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireMember(ctx);
    const unread = await ctx.db
      .query('notifications')
      .withIndex('by_user_read', (q) => q.eq('userId', viewer._id).eq('read', false))
      .take(200);
    for (const notification of unread) {
      await ctx.db.patch('notifications', notification._id, { read: true });
    }
  },
});
