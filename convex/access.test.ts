import { convexTest } from 'convex-test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './_generated/api';
import schema from './schema';
import { modules, seeded } from './testing.setup';

afterEach(() => vi.unstubAllEnvs());

describe('access control', () => {
  it('refuses every read and write when not signed in', async () => {
    const { t, item } = await seeded();
    await expect(t.query(api.items.list, {})).rejects.toThrow('Not signed in');
    await expect(t.query(api.loans.active, {})).rejects.toThrow('Not signed in');
    await expect(t.query(api.events.recent, {})).rejects.toThrow('Not signed in');
    await expect(t.query(api.users.list, {})).rejects.toThrow('Not signed in');
    await expect(t.query(api.notifications.mine, {})).rejects.toThrow('Not signed in');
    await expect(t.mutation(api.loans.checkOut, { itemIds: [item('JET-001')], source: 'manual' })).rejects.toThrow(
      'Not signed in',
    );
    await expect(t.action(api.agent.interpret, { text: 'who has the lidar?' })).rejects.toThrow('Not signed in');
    await expect(t.mutation(api.audio.generateUploadUrl, {})).rejects.toThrow('Not signed in');
  });

  it('makes the first real sign-in the admin and keeps later ones pending until approved', async () => {
    const { t } = await seeded();
    const keeper = t.withIdentity({ subject: 'keeper', issuer: 'https://workos.test', name: 'Keeper' });
    const newcomer = t.withIdentity({ subject: 'newcomer', issuer: 'https://workos.test' });

    expect(await keeper.mutation(api.users.store, {})).toBe('admin');
    expect(await newcomer.mutation(api.users.store, { name: 'New Person', email: 'new@example.com' })).toBe('pending');

    // Pending: signed in, but no lab data.
    expect(await newcomer.query(api.users.me, {})).toMatchObject({ role: 'pending', name: 'New Person' });
    await expect(newcomer.query(api.items.list, {})).rejects.toThrow('Ask the inventory keeper for access');
    await expect(newcomer.query(api.loans.active, {})).rejects.toThrow('Ask the inventory keeper for access');

    // Only an admin can let them in.
    const me = await newcomer.query(api.users.me, {});
    await expect(newcomer.mutation(api.users.setRole, { userId: me!._id, role: 'member' })).rejects.toThrow();
    await keeper.mutation(api.users.setRole, { userId: me!._id, role: 'member' });
    expect(await newcomer.query(api.items.list, {})).toHaveLength(26);

    // Signing in again keeps the role.
    expect(await newcomer.mutation(api.users.store, { name: 'New Person' })).toBe('member');
  });

  it('lets anyone who signs in become a member when OPEN_ACCESS=true', async () => {
    const t = convexTest(schema, modules);
    vi.stubEnv('OPEN_ACCESS', 'true');
    const first = t.withIdentity({ subject: 'first', issuer: 'https://workos.test' });
    const judge = t.withIdentity({ subject: 'judge', issuer: 'https://workos.test' });
    expect(await first.mutation(api.users.store, {})).toBe('admin');
    expect(await judge.mutation(api.users.store, {})).toBe('member');
  });

  it('keeps admin actions and email addresses away from members', async () => {
    const { memberA, admin, item, location } = await seeded();
    await expect(
      memberA.mutation(api.items.create, {
        name: 'Oscilloscope',
        assetTag: 'OSC-001',
        category: 'Test',
        aliases: [],
        homeLocationId: location('Office'),
      }),
    ).rejects.toThrow('Admins only');
    await expect(memberA.mutation(api.items.retire, { itemId: item('TRP-001') })).rejects.toThrow('Admins only');

    expect((await memberA.query(api.users.list, {})).every((user) => user.email === null)).toBe(true);
    expect((await admin.query(api.users.list, {})).some((user) => user.email !== null)).toBe(true);
  });

  it('lets an admin add, edit and retire items', async () => {
    const { admin, location, item } = await seeded();
    const id = await admin.mutation(api.items.create, {
      name: 'Oscilloscope',
      assetTag: 'osc-001',
      category: 'Test',
      aliases: ['Scope', 'scope '],
      homeLocationId: location('Office'),
    });
    expect(await admin.query(api.items.get, { itemId: id })).toMatchObject({
      assetTag: 'OSC-001',
      aliases: ['scope'],
      status: 'available',
      homeLocation: 'Office',
    });
    await expect(
      admin.mutation(api.items.create, {
        name: 'Another',
        assetTag: 'OSC-001',
        category: 'Test',
        aliases: [],
        homeLocationId: location('Office'),
      }),
    ).rejects.toThrow('already used');

    await admin.mutation(api.items.update, { itemId: id, name: 'Rigol oscilloscope', status: 'maintenance' });
    await admin.mutation(api.items.retire, { itemId: id });
    expect(await admin.query(api.items.get, { itemId: id })).toMatchObject({
      name: 'Rigol oscilloscope',
      status: 'retired',
    });

    // An item on loan cannot be retired.
    await expect(admin.mutation(api.items.retire, { itemId: item('LID-001') })).rejects.toThrow('Check the item in');
  });
});
