import { mutation } from './_generated/server';
import { requireMember } from './lib/access';

// Short-lived URL the browser uploads a recorded voice command to.
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireMember(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});
