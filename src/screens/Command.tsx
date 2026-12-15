import { useCallback, useState } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { Badge, Button, Card, ErrorNote, Field, MicIcon, SectionTitle, Tag, inputClass } from '../components/ui';
import { useApp } from '../lib/app';
import { errorMessage, formatDateTime, fromLocalInput, toLocalInput } from '../lib/format';
import { useRecorder } from '../lib/useRecorder';

type Result = FunctionReturnType<typeof api.agent.interpret>;
type Mention = Result['proposal']['items'][number];
type Phase = 'idle' | 'uploading' | 'transcribing' | 'thinking';

const EXAMPLES = [
  "I'm taking the Jetson Orin and two RealSense cameras to the Zuidhorst lab until Friday",
  'Who has the LiDAR?',
  "What's overdue?",
  'Returning everything I borrowed',
];

const PHASE_TEXT: Record<Phase, string> = {
  idle: '',
  uploading: 'Uploading the recording…',
  transcribing: 'Transcribing with AssemblyAI…',
  thinking: 'Working out what you mean…',
};

export function Command() {
  const interpret = useAction(api.agent.interpret);
  const processAudio = useAction(api.voice.processAudio);
  const generateUploadUrl = useMutation(api.audio.generateUploadUrl);

  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ data: Result; source: 'voice' | 'text' } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reset = () => {
    setResult(null);
    setDone(null);
    setError(null);
  };

  const sendText = async (command: string) => {
    const trimmed = command.trim();
    if (trimmed === '' || phase !== 'idle') return;
    reset();
    setPhase('thinking');
    try {
      setResult({ data: await interpret({ text: trimmed }), source: 'text' });
      setText('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhase('idle');
    }
  };

  const sendAudio = useCallback(
    async (audio: Blob) => {
      setResult(null);
      setDone(null);
      setError(null);
      setPhase('uploading');
      try {
        const uploadUrl = await generateUploadUrl({});
        const response = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': audio.type || 'audio/webm' },
          body: audio,
        });
        if (!response.ok) throw new Error('upload failed');
        const { storageId } = (await response.json()) as { storageId: Id<'_storage'> };
        setPhase('transcribing');
        setResult({ data: await processAudio({ storageId }), source: 'voice' });
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setPhase('idle');
      }
    },
    [generateUploadUrl, processAudio],
  );

  const recorder = useRecorder((audio) => void sendAudio(audio));
  const busy = phase !== 'idle';

  return (
    <>
      <div className="flex flex-col items-center gap-3 pt-2">
        <button
          onClick={() => (recorder.recording ? recorder.stop() : void recorder.start())}
          disabled={busy}
          aria-label={recorder.recording ? 'Stop recording' : 'Start recording a voice command'}
          className={`h-28 w-28 rounded-full flex items-center justify-center text-ink shadow-lg transition-colors ${
            recorder.recording ? 'bg-red-600 text-white recording' : 'bg-label hover:bg-label-dark disabled:opacity-50'
          }`}
        >
          {recorder.recording ? <span className="h-8 w-8 rounded-md bg-white" /> : <MicIcon className="h-12 w-12" />}
        </button>
        <p className="text-sm text-muted min-h-5 text-center" aria-live="polite">
          {recorder.recording
            ? `Listening… ${recorder.seconds}s · tap to stop`
            : busy
              ? PHASE_TEXT[phase]
              : 'Tap, then say what you are taking or returning'}
        </p>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void sendText(text);
        }}
      >
        <input
          className={inputClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="…or type it"
          aria-label="Type a command"
          maxLength={1000}
        />
        <Button type="submit" variant="primary" disabled={busy || text.trim() === ''}>
          Send
        </Button>
      </form>

      <ErrorNote>{recorder.error ?? error}</ErrorNote>

      {result && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            <span className="text-muted">{result.source === 'voice' ? 'You said: ' : 'You typed: '}</span>
            <span className="font-medium">“{result.data.transcript}”</span>
          </p>
          {result.data.engineNote && <p className="text-xs text-muted">{result.data.engineNote}</p>}
          {done ? (
            <Card className="!border-emerald-300 !bg-emerald-50">
              <p className="text-sm font-medium">{done}</p>
              <div className="mt-3">
                <Button onClick={reset}>Another command</Button>
              </div>
            </Card>
          ) : (
            <ProposalCard
              key={result.data.utteranceId}
              result={result.data}
              source={result.source}
              onDone={setDone}
              onCancel={reset}
            />
          )}
        </div>
      )}

      {!result && !busy && (
        <div>
          <SectionTitle>Try</SectionTitle>
          <div className="flex flex-col gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                onClick={() => void sendText(example)}
                className="text-left text-sm bg-card border border-line hover:border-ink rounded-lg px-3 py-2"
              >
                “{example}”
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function ProposalCard({
  result,
  source,
  onDone,
  onCancel,
}: {
  result: Result;
  source: 'voice' | 'text';
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { me, go } = useApp();
  const { proposal, utteranceId } = result;
  const users = useQuery(api.users.list);
  const locations = useQuery(api.locations.list);
  const checkOut = useMutation(api.loans.checkOut);
  const checkIn = useMutation(api.loans.checkIn);
  const setOutcome = useMutation(api.utterances.setOutcome);

  const [picked, setPicked] = useState<string[][]>(() => proposal.items.map((mention) => mention.resolvedItemIds));
  const [borrowerId, setBorrowerId] = useState<string>(proposal.borrower ? (proposal.borrower.userId ?? '') : me._id);
  const [locationId, setLocationId] = useState<string>(proposal.destination?.locationId ?? '');
  const [due, setDue] = useState(() => (proposal.dueAt ? toLocalInput(proposal.dueAt) : ''));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (proposal.intent === 'query') {
    return (
      <Card>
        <SectionTitle>Answer</SectionTitle>
        <p className="text-base">{proposal.queryAnswer}</p>
        <div className="mt-3 flex gap-2">
          <Button onClick={onCancel}>Ask something else</Button>
          <Button variant="ghost" onClick={() => go('inventory')}>
            Open inventory
          </Button>
        </div>
      </Card>
    );
  }

  if (proposal.intent === 'unknown') {
    return (
      <Card>
        <p className="text-sm">{proposal.clarificationQuestion}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => go('inventory')}>
            Check out from the inventory
          </Button>
          <Button onClick={() => go('mine')}>Return from my loans</Button>
        </div>
      </Card>
    );
  }

  const isCheckOut = proposal.intent === 'check_out';
  const toggle = (index: number, mention: Mention, itemId: string) => {
    setPicked((current) =>
      current.map((ids, i) => {
        if (i !== index) return ids;
        if (ids.includes(itemId)) return ids.filter((id) => id !== itemId);
        if (ids.length < mention.pick) return [...ids, itemId];
        return mention.pick === 1 ? [itemId] : ids;
      }),
    );
  };

  const itemIds = [...new Set(picked.flat())];
  const canConfirm = itemIds.length > 0 && (!isCheckOut || borrowerId !== '') && !busy;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (isCheckOut) {
        const dueAt = fromLocalInput(due);
        if (dueAt === null) throw new Error('due');
        await checkOut({
          itemIds: itemIds as Id<'items'>[],
          borrowerId: borrowerId as Id<'users'>,
          ...(locationId ? { destinationLocationId: locationId as Id<'locations'> } : {}),
          dueAt,
          source,
          utteranceId,
        });
        const who = borrowerId === me._id ? 'you' : (users?.find((u) => u._id === borrowerId)?.name ?? 'them');
        onDone(
          `Checked out ${itemIds.length} item${itemIds.length === 1 ? '' : 's'} to ${who}, due ${formatDateTime(dueAt)}.`,
        );
      } else {
        const loanIds = proposal.items
          .flatMap((mention) => mention.candidates)
          .filter((candidate) => itemIds.includes(candidate.itemId) && candidate.loanId !== null)
          .map((candidate) => candidate.loanId as Id<'loans'>);
        await checkIn({
          loanIds: [...new Set(loanIds)],
          ...(locationId ? { returnLocationId: locationId as Id<'locations'> } : {}),
          utteranceId,
        });
        onDone(`Returned ${itemIds.length} item${itemIds.length === 1 ? '' : 's'}. Thanks!`);
      }
    } catch (e) {
      setError(e instanceof Error && e.message === 'due' ? 'Pick a due date.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    void setOutcome({ utteranceId, outcome: 'cancelled' });
    onCancel();
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{isCheckOut ? 'Check out' : 'Return'}</h2>
        <Badge tone={isCheckOut ? 'on_loan' : 'available'}>{isCheckOut ? 'not saved yet' : 'not returned yet'}</Badge>
      </div>

      {proposal.items.length === 0 && <p className="text-sm">{proposal.clarificationQuestion}</p>}

      <ul className="flex flex-col gap-3">
        {proposal.items.map((mention, index) => (
          <li key={index} className="flex flex-col gap-2">
            {mention.needsClarification && (
              <p className={`text-sm ${mention.blocked ? 'text-red-800' : 'font-medium'}`}>{mention.note}</p>
            )}
            <div className="flex flex-col gap-1.5">
              {mention.candidates
                .filter((candidate) => mention.needsClarification || mention.resolvedItemIds.includes(candidate.itemId))
                .map((candidate) => {
                  const selected = picked[index].includes(candidate.itemId);
                  return (
                    <button
                      key={candidate.itemId}
                      disabled={!candidate.selectable}
                      aria-pressed={selected}
                      onClick={() => toggle(index, mention, candidate.itemId)}
                      className={`min-h-11 w-full text-left rounded-lg border px-3 py-2 flex items-center gap-2 ${
                        selected
                          ? 'border-ink bg-label/30'
                          : candidate.selectable
                            ? 'border-line bg-white hover:border-ink'
                            : 'border-line bg-line/40 text-muted'
                      }`}
                    >
                      <span
                        className={`h-5 w-5 shrink-0 rounded border flex items-center justify-center text-xs ${
                          selected ? 'bg-ink border-ink text-paper' : 'border-muted'
                        }`}
                        aria-hidden="true"
                      >
                        {selected ? '✓' : ''}
                      </span>
                      <Tag>{candidate.assetTag}</Tag>
                      <span className="text-sm flex-1 min-w-0">{candidate.name}</span>
                      {!candidate.selectable && candidate.holder && (
                        <span className="text-xs shrink-0">with {candidate.holder}</span>
                      )}
                    </button>
                  );
                })}
            </div>
          </li>
        ))}
      </ul>

      {isCheckOut ? (
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Borrower">
            <select className={inputClass} value={borrowerId} onChange={(e) => setBorrowerId(e.target.value)}>
              {borrowerId === '' && <option value="">Who is borrowing?</option>}
              {(users ?? [{ _id: me._id, name: me.name, role: me.role }])
                .filter((u) => u.role !== 'pending')
                .map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name}
                    {u._id === me._id ? ' (me)' : ''}
                  </option>
                ))}
            </select>
          </Field>
          <Field
            label={
              proposal.destination && !proposal.destination.locationId
                ? `Taking it to (“${proposal.destination.spoken}”?)`
                : 'Taking it to'
            }
          >
            <LocationSelect value={locationId} onChange={setLocationId} locations={locations} empty="Not specified" />
          </Field>
          <Field
            label={
              proposal.dueIsDefault
                ? 'Due back (default: 7 days)'
                : `Due back${proposal.dueText ? ` (“${proposal.dueText}”)` : ''}`
            }
          >
            <input type="datetime-local" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </div>
      ) : (
        <Field label="Returned to">
          <LocationSelect value={locationId} onChange={setLocationId} locations={locations} empty="Its home location" />
        </Field>
      )}

      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!canConfirm} onClick={() => void confirm()}>
          {busy
            ? 'Saving…'
            : itemIds.length === 0
              ? 'Pick an item to continue'
              : `Confirm ${isCheckOut ? 'check-out' : 'return'} of ${itemIds.length} item${itemIds.length === 1 ? '' : 's'}`}
        </Button>
        <Button onClick={cancel}>Cancel</Button>
      </div>
    </Card>
  );
}

function LocationSelect({
  value,
  onChange,
  locations,
  empty,
}: {
  value: string;
  onChange: (value: string) => void;
  locations: { _id: string; name: string }[] | undefined;
  empty: string;
}) {
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {locations?.map((location) => (
        <option key={location._id} value={location._id}>
          {location.name}
        </option>
      ))}
    </select>
  );
}
