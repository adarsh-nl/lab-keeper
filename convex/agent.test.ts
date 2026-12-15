import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { amsterdamEpoch, parseDue } from './lib/time';
import { DAY, seeded } from './testing.setup';

// No LLM key is set in tests, so these run the built-in parser end to end:
// action -> snapshot -> extraction -> matching rules -> proposal -> confirm.
// The matching and clarification rules are the same ones the Mastra agent's output goes through.

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z')); // Tuesday 11:00 in Amsterdam
});
afterEach(() => vi.useRealTimers());

const tags = (candidates: { assetTag: string }[]) => candidates.map((c) => c.assetTag);

describe('agent.interpret (example utterances from the brief)', () => {
  it('check-out with an ambiguous item: resolves the Orin, asks which RealSense, then saves on confirm', async () => {
    const { t, memberA, item, location } = await seeded();
    const result = await memberA.action(api.agent.interpret, {
      text: "I'm taking the Jetson Orin and two RealSense cameras to the Zuidhorst lab until Friday.",
    });
    expect(result.engine).toBe('rules');
    const { proposal } = result;
    expect(proposal.intent).toBe('check_out');

    const [orin, realsense] = proposal.items;
    expect(orin).toMatchObject({ needsClarification: false, resolvedItemIds: [item('JET-001')] });
    expect(realsense).toMatchObject({
      quantity: 2,
      pick: 2,
      needsClarification: true,
      blocked: false,
      resolvedItemIds: [],
    });
    expect(tags(realsense.candidates)).toEqual(['CAM-001', 'CAM-002', 'CAM-003', 'CAM-004']);
    expect(proposal.clarificationQuestion).toContain('Which 2 do you mean');

    expect(proposal.destination).toMatchObject({ locationId: location('Zuidhorst Lab'), name: 'Zuidhorst Lab' });
    expect(proposal.borrower).toBeNull();
    expect(proposal.dueIsDefault).toBe(false);
    expect(new Date(proposal.dueAt!).toISOString()).toBe('2026-12-18T17:00:00.000Z'); // Friday 18:00 Amsterdam

    // Nothing is saved until the user confirms.
    expect((await memberA.query(api.items.list, {})).find((i) => i.assetTag === 'JET-001')?.status).toBe('available');

    await memberA.mutation(api.loans.checkOut, {
      itemIds: [item('JET-001'), item('CAM-001'), item('CAM-003')],
      destinationLocationId: proposal.destination!.locationId as Id<'locations'>,
      dueAt: proposal.dueAt!,
      source: 'text',
      utteranceId: result.utteranceId,
    });
    expect((await memberA.query(api.loans.mine, {})).map((l) => l.assetTag).sort()).toEqual(
      ['CAM-001', 'CAM-003', 'CAM-005', 'JET-001', 'JET-004'].sort(),
    );
    const utterance = await t.run((ctx) => ctx.db.get('utterances', result.utteranceId));
    expect(utterance).toMatchObject({ inputMode: 'text', intent: 'check_out', outcome: 'confirmed' });
  });

  it('check-out with a due day: "back Monday"', async () => {
    const { memberA, item } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, {
      text: 'Checking out the Livox LiDAR for the outdoor experiment, back Monday.',
    });
    expect(proposal.items).toHaveLength(1);
    expect(proposal.items[0]).toMatchObject({ needsClarification: false, resolvedItemIds: [item('LID-002')] });
    expect(new Date(proposal.dueAt!).toISOString()).toBe('2026-12-21T17:00:00.000Z');
    expect(proposal.clarificationQuestion).toBeNull();
  });

  it('does not offer an item that is already on loan', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, {
      text: 'Checking out the Ouster LiDAR, back Monday.',
    });
    expect(proposal.items[0]).toMatchObject({ blocked: true, needsClarification: true, resolvedItemIds: [] });
    expect(proposal.items[0].note).toContain('Ouster OS1 LiDAR (LID-001) is on loan to Demo Member B');
  });

  it('uses the default 7-day loan when no due date is said', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'I am taking the thermal camera' });
    expect(proposal.dueIsDefault).toBe(true);
    expect(Math.abs(proposal.dueAt! - (Date.now() + 7 * DAY))).toBeLessThan(1000);
  });

  it("check-in of the speaker's own loans", async () => {
    const { memberA, item } = await seeded();
    const result = await memberA.action(api.agent.interpret, { text: "I'm bringing back the Xavier and the ZED." });
    const { proposal } = result;
    expect(proposal.intent).toBe('check_in');
    expect(proposal.items.map((m) => m.resolvedItemIds)).toEqual([[item('JET-004')], [item('CAM-005')]]);
    expect(proposal.clarificationQuestion).toBeNull();

    const loanIds = proposal.items.flatMap((m) => m.candidates.map((c) => c.loanId as Id<'loans'>));
    await memberA.mutation(api.loans.checkIn, { loanIds, utteranceId: result.utteranceId });
    expect(await memberA.query(api.loans.mine, {})).toHaveLength(0);
  });

  it('"returning everything I borrowed" lists all of the speaker\'s loans', async () => {
    const { memberA, item } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'Returning everything I borrowed.' });
    expect(proposal.intent).toBe('check_in');
    expect(proposal.items.flatMap((m) => m.resolvedItemIds).sort()).toEqual([item('JET-004'), item('CAM-005')].sort());
  });

  it('asks before returning something another person borrowed', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'I am returning the Ouster' });
    expect(proposal.items[0]).toMatchObject({ needsClarification: true, blocked: false, resolvedItemIds: [] });
    expect(proposal.items[0].note).toContain('is on loan to Demo Member B. Are you returning it for them?');
    expect(proposal.items[0].candidates[0]).toMatchObject({ assetTag: 'LID-001', selectable: true });
  });

  it('answers "who has the LiDAR?", "what\'s overdue?" and "where is the event camera?" from live data', async () => {
    const { memberA } = await seeded();
    const ask = async (text: string) => (await memberA.action(api.agent.interpret, { text })).proposal;

    const who = await ask('Who has the LiDAR?');
    expect(who.intent).toBe('query');
    expect(who.queryAnswer).toContain('Ouster OS1 LiDAR (LID-001) is with Demo Member B at Robotics Arena, due');
    expect(who.queryAnswer).toContain('Livox Mid-360 LiDAR (LID-002) is available at PS Lab Storage.');

    expect((await ask("What's overdue?")).queryAnswer).toBe(
      'NVIDIA Jetson Xavier NX (JET-004) with Demo Member A, 2 days overdue.',
    );
    expect((await ask('Where is the event camera?')).queryAnswer).toBe(
      'Prophesee event camera (CAM-006) is available at PS Lab Storage.',
    );
  });

  it('logs a loan for someone else with a destination and a duration', async () => {
    const { memberA, item, user, location } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, {
      text: 'Demo Member B is taking the Jetson Nano to Carré for two weeks.',
    });
    expect(proposal.intent).toBe('check_out');
    expect(proposal.items[0].resolvedItemIds).toEqual([item('JET-003')]);
    expect(proposal.borrower).toMatchObject({ userId: user('Demo Member B'), name: 'Demo Member B' });
    expect(proposal.destination).toMatchObject({ locationId: location('Carré Lab') });
    expect(new Date(proposal.dueAt!).toISOString()).toBe('2026-12-29T17:00:00.000Z');
  });

  it('"Can I grab a Jetson?" lists the Jetsons and only lets you pick available ones', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'Can I grab a Jetson?' });
    expect(proposal.intent).toBe('check_out');
    const [jetson] = proposal.items;
    expect(jetson.needsClarification).toBe(true);
    expect(tags(jetson.candidates)).toEqual(['JET-001', 'JET-002', 'JET-003', 'JET-004']);
    expect(jetson.candidates.map((c) => c.selectable)).toEqual([true, true, true, false]); // JET-004 is on loan
  });

  it('says how many are available when asked for more', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'Taking three D435 cameras' });
    expect(proposal.items[0]).toMatchObject({ quantity: 3, pick: 2, needsClarification: true });
    expect(proposal.items[0].note).toBe('You asked for 3, but only 2 are available. Take those?');
  });

  it('takes both units when exactly the requested number is available', async () => {
    const { memberA, item } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'Taking two D435 cameras until tomorrow' });
    expect(proposal.items[0]).toMatchObject({ needsClarification: false });
    expect(proposal.items[0].resolvedItemIds.sort()).toEqual([item('CAM-001'), item('CAM-002')].sort());
    expect(new Date(proposal.dueAt!).toISOString()).toBe('2026-12-16T17:00:00.000Z');
  });

  it('asks to rephrase when it is not a command', async () => {
    const { memberA } = await seeded();
    const { proposal } = await memberA.action(api.agent.interpret, { text: 'Thanks, bye.' });
    expect(proposal.intent).toBe('unknown');
    expect(proposal.clarificationQuestion).toContain('Try rephrasing');
  });

  it('refuses voice input cleanly when AssemblyAI is not configured', async () => {
    const { t, memberA } = await seeded();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['not really audio'])));
    await expect(memberA.action(api.voice.processAudio, { storageId })).rejects.toThrow('ASSEMBLYAI_API_KEY');
  });
});

describe('due dates', () => {
  it('reads Amsterdam wall-clock time in winter and summer', () => {
    expect(new Date(amsterdamEpoch(2026, 12, 18)).toISOString()).toBe('2026-12-18T17:00:00.000Z');
    expect(new Date(amsterdamEpoch(2027, 7, 2, 9, 30)).toISOString()).toBe('2027-07-02T07:30:00.000Z');
  });

  it('parses the formats the agent may return and rejects the past', () => {
    const now = Date.parse('2026-12-15T10:00:00Z');
    expect(parseDue('2026-12-18', now)).toBe(Date.parse('2026-12-18T17:00:00Z'));
    expect(parseDue('2026-12-18T09:30', now)).toBe(Date.parse('2026-12-18T08:30:00Z'));
    expect(parseDue('2026-12-18T09:30:00+01:00', now)).toBe(Date.parse('2026-12-18T08:30:00Z'));
    expect(parseDue('2026-12-01', now)).toBeNull();
    expect(parseDue('next friday', now)).toBeNull();
    expect(parseDue(null, now)).toBeNull();
  });
});
