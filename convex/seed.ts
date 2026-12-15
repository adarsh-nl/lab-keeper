import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import type { Id } from './_generated/dataModel';

// Demo data only. These are placeholder records, not a real lab inventory, and
// the users are not real people.
//
//   npx convex run seed:run                  # load once (does nothing if items exist)
//   npx convex run seed:run '{"reset":true}' # wipe the app tables, then load again

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const LOCATIONS = [
  { name: 'PS Lab Storage', aliases: ['storage', 'lab storage', 'ps lab'] },
  { name: 'Zuidhorst Lab', aliases: ['zuidhorst', 'zuidhorst lab'], building: 'Zuidhorst' },
  { name: 'Carré Lab', aliases: ['carre', 'carré', 'carre lab'], building: 'Carré' },
  { name: 'Robotics Arena', aliases: ['arena', 'robotics arena'] },
  { name: 'Office', aliases: ['office', 'my office', 'desk'] },
] as const;

type LocationName = (typeof LOCATIONS)[number]['name'];

// [assetTag, name, category, aliases]
const ITEMS: Array<[string, string, string, string[]]> = [
  ['JET-001', 'NVIDIA Jetson AGX Orin Developer Kit', 'Compute', ['orin', 'agx orin', 'jetson orin']],
  ['JET-002', 'NVIDIA Jetson Orin Nano Developer Kit', 'Compute', ['orin nano']],
  ['JET-003', 'NVIDIA Jetson Nano', 'Compute', ['nano', 'jetson nano']],
  ['JET-004', 'NVIDIA Jetson Xavier NX', 'Compute', ['xavier', 'xavier nx']],
  ['CAM-001', 'Intel RealSense D435i (unit 1)', 'Depth camera', ['realsense', 'd435', 'd435i', 'depth camera']],
  ['CAM-002', 'Intel RealSense D435i (unit 2)', 'Depth camera', ['realsense', 'd435', 'd435i', 'depth camera']],
  ['CAM-003', 'Intel RealSense D455', 'Depth camera', ['realsense', 'd455']],
  ['CAM-004', 'Intel RealSense L515', 'Depth camera', ['realsense', 'l515', 'lidar camera']],
  ['CAM-005', 'Stereolabs ZED 2i', 'Stereo camera', ['zed', 'zed 2', 'stereo camera']],
  ['CAM-006', 'Prophesee event camera', 'Event camera', ['event camera', 'dvs', 'neuromorphic camera']],
  ['CAM-007', 'FLIR thermal camera', 'Thermal camera', ['thermal', 'flir', 'infrared camera']],
  ['CAM-008', 'Logitech Brio webcam', 'Webcam', ['brio', 'webcam']],
  ['LID-001', 'Ouster OS1 LiDAR', 'LiDAR', ['lidar', 'ouster', 'os1']],
  ['LID-002', 'Livox Mid-360 LiDAR', 'LiDAR', ['lidar', 'livox', 'mid 360']],
  ['SEN-001', 'Xsens MTi IMU', 'IMU', ['imu', 'xsens']],
  ['SEN-002', 'mmWave radar sensor', 'Radar', ['radar', 'mmwave']],
  ['SEN-003', 'UWB positioning kit', 'Positioning', ['uwb', 'anchors', 'tags']],
  ['MCU-001', 'Arduino Uno kit', 'Microcontroller', ['arduino', 'uno']],
  ['MCU-002', 'ESP32-S3 development board', 'Microcontroller', ['esp32', 'esp32 s3']],
  ['MCU-003', 'Raspberry Pi 5 kit', 'Single-board computer', ['raspberry pi', 'pi 5', 'rpi']],
  ['MCU-004', 'Nordic nRF52840 DK', 'Microcontroller', ['nordic', 'nrf', 'bluetooth board']],
  ['AUD-001', 'USB microphone array', 'Audio', ['mic array', 'microphone']],
  ['NET-001', 'Portable Wi-Fi router', 'Network', ['router', 'hotspot']],
  ['PWR-001', 'USB-C power meter', 'Power', ['power meter']],
  ['TRP-001', 'Camera tripod', 'Mount', ['tripod']],
  ['TRP-002', 'Sensor mounting rig', 'Mount', ['rig', 'mount']],
];

const USERS = [
  { key: 'admin', name: 'Demo Admin', role: 'admin' },
  { key: 'member-a', name: 'Demo Member A', role: 'member' },
  { key: 'member-b', name: 'Demo Member B', role: 'member' },
] as const;

type UserKey = (typeof USERS)[number]['key'];

// Offsets are relative to the moment the seed runs. The items used in the demo
// script (Jetson AGX Orin, the RealSense cameras) stay available on purpose.
const LOANS: Array<{
  assetTag: string;
  borrower: UserKey;
  destination: LocationName;
  outAgo: number;
  dueIn: number; // negative = already overdue
  returnedAgo?: number;
}> = [
  { assetTag: 'JET-004', borrower: 'member-a', destination: 'Zuidhorst Lab', outAgo: 9 * DAY, dueIn: -2 * DAY },
  { assetTag: 'LID-001', borrower: 'member-b', destination: 'Robotics Arena', outAgo: 6 * DAY, dueIn: 12 * HOUR },
  { assetTag: 'CAM-005', borrower: 'member-a', destination: 'Carré Lab', outAgo: 2 * DAY, dueIn: 5 * DAY },
  { assetTag: 'MCU-003', borrower: 'member-b', destination: 'Office', outAgo: 1 * DAY, dueIn: 6 * DAY },
  {
    assetTag: 'CAM-006',
    borrower: 'admin',
    destination: 'Carré Lab',
    outAgo: 20 * DAY,
    dueIn: -13 * DAY,
    returnedAgo: 14 * DAY,
  },
];

const APP_TABLES = [
  'events',
  'reminders',
  'notifications',
  'utterances',
  'loans',
  'items',
  'locations',
  'users',
] as const;

export const run = internalMutation({
  args: { reset: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (args.reset) {
      for (const table of APP_TABLES) {
        // Demo-sized tables: a single transaction is enough.
        for (const doc of await ctx.db.query(table).take(2000)) {
          await ctx.db.delete(table, doc._id);
        }
      }
    } else if ((await ctx.db.query('items').first()) !== null) {
      return { seeded: false, reason: 'items already exist; pass {"reset": true} to wipe and reload' };
    }

    const now = Date.now();

    const locationIds = new Map<string, Id<'locations'>>();
    for (const location of LOCATIONS) {
      locationIds.set(
        location.name,
        await ctx.db.insert('locations', {
          name: location.name,
          aliases: [...location.aliases],
          ...('building' in location ? { building: location.building } : {}),
        }),
      );
    }
    const storageId = locationIds.get('PS Lab Storage')!;

    const userIds = new Map<UserKey, Id<'users'>>();
    for (const user of USERS) {
      userIds.set(
        user.key,
        await ctx.db.insert('users', {
          tokenIdentifier: `demo|${user.key}`,
          name: user.name,
          email: `demo-${user.key}@example.com`,
          role: user.role,
          createdAt: now,
        }),
      );
    }

    const itemIds = new Map<string, Id<'items'>>();
    for (const [assetTag, name, category, aliases] of ITEMS) {
      itemIds.set(
        assetTag,
        await ctx.db.insert('items', {
          name,
          assetTag,
          category,
          aliases,
          homeLocationId: storageId,
          currentLocationId: storageId,
          status: 'available',
          createdAt: now,
        }),
      );
    }

    for (const loan of LOANS) {
      const itemId = itemIds.get(loan.assetTag)!;
      const borrowerId = userIds.get(loan.borrower)!;
      const destinationLocationId = locationIds.get(loan.destination)!;
      const checkedOutAt = now - loan.outAgo;
      const returnedAt = loan.returnedAgo === undefined ? undefined : now - loan.returnedAgo;

      const loanId = await ctx.db.insert('loans', {
        itemId,
        borrowerId,
        loggedById: borrowerId,
        destinationLocationId,
        checkedOutAt,
        dueAt: now + loan.dueIn,
        status: returnedAt === undefined ? 'active' : 'returned',
        source: 'manual',
        ...(returnedAt === undefined ? {} : { returnedAt }),
      });
      await ctx.db.insert('events', { type: 'check_out', itemId, loanId, actorId: borrowerId, at: checkedOutAt });

      if (returnedAt === undefined) {
        await ctx.db.patch('items', itemId, { status: 'on_loan', currentLocationId: destinationLocationId });
      } else {
        await ctx.db.insert('events', { type: 'check_in', itemId, loanId, actorId: borrowerId, at: returnedAt });
      }
    }

    return {
      seeded: true,
      locations: LOCATIONS.length,
      users: USERS.length,
      items: ITEMS.length,
      loans: LOANS.length,
    };
  },
});
