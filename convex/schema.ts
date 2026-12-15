import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

// All times are epoch milliseconds (UTC). The UI displays them in Europe/Amsterdam.

export default defineSchema({
  users: defineTable({
    // WorkOS identity (`tokenIdentifier` from ctx.auth.getUserIdentity()).
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    // 'pending' users have signed in but an admin has not let them in yet.
    role: v.union(v.literal('pending'), v.literal('member'), v.literal('admin')),
    createdAt: v.number(),
  })
    .index('by_token', ['tokenIdentifier'])
    .index('by_email', ['email']),

  locations: defineTable({
    name: v.string(),
    aliases: v.array(v.string()),
    building: v.optional(v.string()),
  }).index('by_name', ['name']),

  // One row per physical unit: two identical cameras are two rows with their own asset tags.
  items: defineTable({
    name: v.string(),
    assetTag: v.string(),
    category: v.string(),
    aliases: v.array(v.string()),
    description: v.optional(v.string()),
    homeLocationId: v.id('locations'),
    currentLocationId: v.id('locations'),
    status: v.union(v.literal('available'), v.literal('on_loan'), v.literal('maintenance'), v.literal('retired')),
    qrCode: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_status', ['status'])
    .index('by_category', ['category'])
    .index('by_assetTag', ['assetTag'])
    .index('by_currentLocation', ['currentLocationId'])
    .searchIndex('search_name', { searchField: 'name' }),

  loans: defineTable({
    itemId: v.id('items'),
    borrowerId: v.id('users'),
    loggedById: v.id('users'),
    destinationLocationId: v.optional(v.id('locations')),
    checkedOutAt: v.number(),
    dueAt: v.number(),
    returnedAt: v.optional(v.number()),
    status: v.union(v.literal('active'), v.literal('returned')),
    conditionOnReturn: v.optional(v.string()),
    source: v.union(v.literal('voice'), v.literal('text'), v.literal('manual')),
    utteranceId: v.optional(v.id('utterances')),
    dueJobId: v.optional(v.id('_scheduled_functions')),
    overdueJobId: v.optional(v.id('_scheduled_functions')),
  })
    .index('by_item', ['itemId'])
    .index('by_borrower', ['borrowerId'])
    .index('by_status', ['status'])
    .index('by_dueAt', ['dueAt'])
    .index('by_borrower_status', ['borrowerId', 'status']),

  events: defineTable({
    type: v.union(
      v.literal('check_out'),
      v.literal('check_in'),
      v.literal('item_added'),
      v.literal('item_edited'),
      v.literal('reminder_sent'),
      v.literal('overdue'),
    ),
    itemId: v.optional(v.id('items')),
    loanId: v.optional(v.id('loans')),
    actorId: v.id('users'),
    at: v.number(),
    note: v.optional(v.string()),
  })
    .index('by_at', ['at'])
    .index('by_item', ['itemId'])
    .index('by_loan', ['loanId']),

  reminders: defineTable({
    loanId: v.id('loans'),
    userId: v.id('users'),
    kind: v.union(v.literal('due_soon'), v.literal('overdue'), v.literal('manual')),
    channel: v.union(v.literal('in_app'), v.literal('email')),
    scheduledFor: v.number(),
    sentAt: v.optional(v.number()),
    status: v.union(v.literal('scheduled'), v.literal('sent'), v.literal('cancelled')),
  })
    .index('by_loan', ['loanId'])
    .index('by_user', ['userId'])
    .index('by_status', ['status']),

  notifications: defineTable({
    userId: v.id('users'),
    message: v.string(),
    loanId: v.optional(v.id('loans')),
    read: v.boolean(),
    createdAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_user_read', ['userId', 'read']),

  utterances: defineTable({
    userId: v.id('users'),
    audioStorageId: v.optional(v.id('_storage')),
    transcript: v.string(),
    inputMode: v.union(v.literal('voice'), v.literal('text')),
    intent: v.optional(
      v.union(v.literal('check_out'), v.literal('check_in'), v.literal('query'), v.literal('unknown')),
    ),
    parsed: v.optional(v.any()),
    outcome: v.optional(
      v.union(v.literal('confirmed'), v.literal('clarified'), v.literal('cancelled'), v.literal('failed')),
    ),
    createdAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_createdAt', ['createdAt']),
});
