import { useState } from 'react';
import * as Sentry from '@sentry/react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { useApp } from '../lib/app';
import { errorMessage, formatDateTime } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Badge, Button, Card, DueText, Empty, ErrorNote, Field, SectionTitle, Tag, inputClass } from '../components/ui';

export function Admin() {
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Inventory keeper</h1>
      <Members />
      <OpenLoans />
      <AddItem />
      <Locations />
      {import.meta.env.VITE_SENTRY_DSN && (
        <Card>
          <SectionTitle>Error monitoring</SectionTitle>
          <Button onClick={() => Sentry.captureException(new Error('Lab Keeper test error'))}>
            Send a test error to Sentry
          </Button>
        </Card>
      )}
    </>
  );
}

function Members() {
  const { me } = useApp();
  const users = useQuery(api.users.list);
  const setRole = useMutation(api.users.setRole);
  const [error, setError] = useState<string | null>(null);

  const change = (userId: Id<'users'>, role: 'pending' | 'member' | 'admin') => {
    setError(null);
    setRole({ userId, role }).catch((e) => setError(errorMessage(e)));
  };
  const sorted = [...(users ?? [])].sort((a, b) => Number(b.role === 'pending') - Number(a.role === 'pending'));

  return (
    <Card>
      <SectionTitle>Members</SectionTitle>
      <ErrorNote>{error}</ErrorNote>
      {users === undefined ? (
        <Empty>Loading…</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {sorted.map((user) => (
            <li key={user._id} className="py-2 flex items-center gap-2 flex-wrap">
              <span className="flex-1 min-w-40">
                <span className="block text-sm font-medium truncate">
                  {user.name}
                  {user._id === me._id ? ' (you)' : ''}
                </span>
                {user.email && <span className="block text-xs text-muted truncate">{user.email}</span>}
              </span>
              <Badge tone={user.role}>{user.role === 'pending' ? 'waiting for access' : user.role}</Badge>
              {user._id !== me._id && user.role === 'pending' && (
                <Button variant="primary" onClick={() => change(user._id, 'member')}>
                  Let in
                </Button>
              )}
              {user._id !== me._id && user.role === 'member' && (
                <>
                  <Button onClick={() => change(user._id, 'admin')}>Make admin</Button>
                  <Button variant="ghost" onClick={() => change(user._id, 'pending')}>
                    Remove access
                  </Button>
                </>
              )}
              {user._id !== me._id && user.role === 'admin' && (
                <Button onClick={() => change(user._id, 'member')}>Make member</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function OpenLoans() {
  const { openItem } = useApp();
  const loans = useQuery(api.loans.active);
  const sendManual = useMutation(api.reminders.sendManual);
  const now = useNow();
  const [sent, setSent] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const remind = (loanId: Id<'loans'>) => {
    setError(null);
    sendManual({ loanId })
      .then(() => setSent((ids) => [...ids, loanId]))
      .catch((e) => setError(errorMessage(e)));
  };

  return (
    <Card>
      <SectionTitle>Open loans</SectionTitle>
      <ErrorNote>{error}</ErrorNote>
      {loans === undefined ? (
        <Empty>Loading…</Empty>
      ) : loans.length === 0 ? (
        <Empty>Nothing is out.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {loans.map((loan) => (
            <li key={loan._id} className="py-2 flex items-center gap-2">
              <button
                className="flex-1 min-w-0 text-left flex items-center gap-2"
                onClick={() => openItem(loan.itemId)}
              >
                <Tag>{loan.assetTag}</Tag>
                <span className="min-w-0">
                  <span className="block text-sm">{loan.itemName}</span>
                  <span className="block text-xs text-muted">
                    <strong className="text-ink">{loan.borrower}</strong> · due {formatDateTime(loan.dueAt)} ·{' '}
                    <DueText dueAt={loan.dueAt} now={now} />
                  </span>
                </span>
              </button>
              <Button disabled={sent.includes(loan._id)} onClick={() => remind(loan._id)}>
                {sent.includes(loan._id) ? 'Reminded' : 'Remind'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AddItem() {
  const locations = useQuery(api.locations.list);
  const create = useMutation(api.items.create);
  const [name, setName] = useState('');
  const [assetTag, setAssetTag] = useState('');
  const [category, setCategory] = useState('');
  const [aliases, setAliases] = useState('');
  const [homeLocationId, setHomeLocationId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const home = homeLocationId || locations?.[0]?._id || '';
  const submit = async () => {
    setError(null);
    setMessage(null);
    if (!home) return setError('Add a location first.');
    try {
      await create({ name, assetTag, category, aliases: aliases.split(','), homeLocationId: home as Id<'locations'> });
      setMessage(`Added ${name} (${assetTag.toUpperCase()}).`);
      setName('');
      setAssetTag('');
      setAliases('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Card>
      <SectionTitle>Add an item</SectionTitle>
      <form
        className="grid sm:grid-cols-2 gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Asset tag">
          <input
            className={inputClass}
            value={assetTag}
            onChange={(e) => setAssetTag(e.target.value)}
            placeholder="CAM-009"
            required
          />
        </Field>
        <Field label="Category">
          <input
            className={inputClass}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Depth camera"
          />
        </Field>
        <Field label="Home location">
          <select className={inputClass} value={home} onChange={(e) => setHomeLocationId(e.target.value)}>
            {locations?.map((l) => (
              <option key={l._id} value={l._id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Aliases people say (comma separated)">
            <input
              className={inputClass}
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="realsense, d455"
            />
          </Field>
        </div>
        <div className="sm:col-span-2 flex flex-col gap-2 items-start">
          <ErrorNote>{error}</ErrorNote>
          {message && <p className="text-sm text-emerald-800">{message}</p>}
          <Button type="submit" variant="primary">
            Add item
          </Button>
        </div>
      </form>
      <p className="text-xs text-muted mt-3">To edit or retire an item, open it from the inventory.</p>
    </Card>
  );
}

function Locations() {
  const locations = useQuery(api.locations.list);
  const create = useMutation(api.locations.create);
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await create({ name, aliases: aliases.split(',') });
      setName('');
      setAliases('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Card>
      <SectionTitle>Locations</SectionTitle>
      <ul className="flex flex-wrap gap-2 mb-3">
        {locations?.map((l) => (
          <li
            key={l._id}
            className="text-sm bg-white border border-line rounded-full px-3 py-1"
            title={l.aliases.join(', ')}
          >
            {l.name}
          </li>
        ))}
      </ul>
      <form
        className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field label="New location">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Aliases (comma separated)">
          <input className={inputClass} value={aliases} onChange={(e) => setAliases(e.target.value)} />
        </Field>
        <Button type="submit">Add</Button>
      </form>
      <div className="mt-2">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Card>
  );
}
