// @vitest-environment node
import { createMockModel } from '@mastra/core/test-utils/llm-mock';
import { describe, expect, it } from 'vitest';
import { runAgent } from './agent';
import type { Extraction, Snapshot } from './lib/interpret';

// Runs the real Mastra Agent (tools, structured output) against a mock model,
// so the wiring is checked without an LLM key. It does not test a real model's judgement.

const snapshot: Snapshot = {
  viewer: { _id: 'u1', name: 'Demo Member A' },
  now: Date.parse('2026-12-15T10:00:00Z'),
  users: [{ _id: 'u1', name: 'Demo Member A' }],
  locations: [{ _id: 'l1', name: 'Zuidhorst Lab', aliases: ['zuidhorst'] }],
  items: [
    {
      _id: 'i1',
      name: 'NVIDIA Jetson AGX Orin Developer Kit',
      assetTag: 'JET-001',
      aliases: ['orin'],
      category: 'Compute',
      status: 'available',
      location: 'PS Lab Storage',
      loanId: null,
      holderId: null,
      holder: null,
      dueAt: null,
    },
  ],
};

describe('Mastra agent wiring', () => {
  it('returns the structured extraction produced by the model', async () => {
    const said: Extraction = {
      intent: 'check_out',
      items: [{ spoken: 'the Orin', quantity: 1 }],
      allMine: false,
      borrower: null,
      destination: 'Zuidhorst lab',
      dueAt: '2026-12-18',
      dueText: 'until Friday',
      queryAnswer: null,
    };
    let prompt = '';
    const model = createMockModel({
      mockText: said,
      version: 'v2',
      spyGenerate: (props) => (prompt = JSON.stringify(props)),
      spyStream: (props) => (prompt = JSON.stringify(props)),
    });
    const extraction = await runAgent("I'm taking the Orin to the Zuidhorst lab until Friday", snapshot, model);
    expect(extraction).toEqual(said);

    // The model was given the instructions, the clock, the speaker and the six read-only tools.
    expect(prompt).toContain('You are Lab Keeper');
    expect(prompt).toContain('Tuesday 2026-12-15 11:00');
    expect(prompt).toContain('Demo Member A');
    for (const tool of ['searchItems', 'getItem', 'findUser', 'listLocations', 'getOpenLoans', 'getCurrentTime']) {
      expect(prompt).toContain(tool);
    }
  });

  it('rejects output that does not match the schema', async () => {
    const model = createMockModel({ mockText: { intent: 'dance' }, version: 'v2' });
    await expect(runAgent('hello', snapshot, model)).rejects.toThrow();
  });
});
