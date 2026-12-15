'use node';

import { AssemblyAI } from 'assemblyai';
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { action } from './_generated/server';
import { runInterpret, type InterpretResult } from './agent';

// Voice command: the browser uploads the recording to Convex file storage, this
// action transcribes it with AssemblyAI and hands the text to the agent.
export const processAudio = action({
  args: { storageId: v.id('_storage') },
  handler: async (ctx, args): Promise<InterpretResult> => {
    await ctx.runQuery(internal.agentData.requireAccess, {});

    const apiKey = process.env.ASSEMBLYAI_API_KEY;
    if (!apiKey) {
      throw new ConvexError(
        'Voice input is not set up yet (ASSEMBLYAI_API_KEY is missing on the Convex deployment). Type the command instead.',
      );
    }
    const audio = await ctx.storage.get(args.storageId);
    if (audio === null) throw new ConvexError('The recording was not found. Please try again.');

    const client = new AssemblyAI({ apiKey });
    const transcript = await client.transcripts.transcribe({ audio: new Uint8Array(await audio.arrayBuffer()) });
    if (transcript.status === 'error') {
      console.error('AssemblyAI transcription failed', transcript.error);
      throw new ConvexError('The recording could not be transcribed. Try again or type the command.');
    }
    const text = (transcript.text ?? '').trim();
    if (text === '') throw new ConvexError("I didn't hear anything. Try again a little closer to the microphone.");

    return await runInterpret(ctx, { text, inputMode: 'voice', audioStorageId: args.storageId });
  },
});
