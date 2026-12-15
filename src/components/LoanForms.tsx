import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { useApp } from '../lib/app';
import { errorMessage, fromLocalInput, toLocalInput } from '../lib/format';
import { Button, ErrorNote, Field, inputClass } from './ui';

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Manual check-out: who, where to, until when. */
export function CheckOutForm({ itemIds, onDone }: { itemIds: Id<'items'>[]; onDone: () => void }) {
  const { me } = useApp();
  const users = useQuery(api.users.list);
  const locations = useQuery(api.locations.list);
  const checkOut = useMutation(api.loans.checkOut);
  const [borrowerId, setBorrowerId] = useState<string>(me._id);
  const [locationId, setLocationId] = useState('');
  const [due, setDue] = useState(() => toLocalInput(Date.now() + WEEK));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const dueAt = fromLocalInput(due);
    if (dueAt === null) return setError('Pick a due date.');
    setBusy(true);
    setError(null);
    try {
      await checkOut({
        itemIds,
        borrowerId: borrowerId as Id<'users'>,
        ...(locationId ? { destinationLocationId: locationId as Id<'locations'> } : {}),
        dueAt,
        source: 'manual',
      });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Field label="Borrower">
        <select className={inputClass} value={borrowerId} onChange={(e) => setBorrowerId(e.target.value)}>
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
      <Field label="Taking it to">
        <select className={inputClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">Not specified</option>
          {locations?.map((l) => (
            <option key={l._id} value={l._id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Due back">
        <input type="datetime-local" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <Button variant="primary" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking out…' : 'Check out'}
      </Button>
    </div>
  );
}

/** Manual check-in of one or more loans. */
export function CheckInForm({ loanIds, onDone }: { loanIds: Id<'loans'>[]; onDone: () => void }) {
  const locations = useQuery(api.locations.list);
  const checkIn = useMutation(api.loans.checkIn);
  const [locationId, setLocationId] = useState('');
  const [condition, setCondition] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await checkIn({
        loanIds,
        ...(locationId ? { returnLocationId: locationId as Id<'locations'> } : {}),
        ...(condition.trim() ? { conditionOnReturn: condition.trim() } : {}),
      });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Field label="Returned to">
        <select className={inputClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">Its home location</option>
          {locations?.map((l) => (
            <option key={l._id} value={l._id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Condition (optional)">
        <input
          className={inputClass}
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          placeholder="Anything broken or missing?"
        />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <Button variant="primary" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking in…' : 'Check in'}
      </Button>
    </div>
  );
}
