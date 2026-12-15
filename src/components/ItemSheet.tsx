import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { useApp } from '../lib/app';
import { errorMessage, formatDateTime } from '../lib/format';
import { useNow } from '../lib/useNow';
import { CheckInForm, CheckOutForm } from './LoanForms';
import {
  Badge,
  Button,
  DueText,
  Empty,
  ErrorNote,
  Field,
  SectionTitle,
  Sheet,
  StatusBadge,
  Tag,
  inputClass,
} from './ui';

export function ItemSheet({ itemId, onClose }: { itemId: Id<'items'>; onClose: () => void }) {
  const { me } = useApp();
  const item = useQuery(api.items.get, { itemId });
  const now = useNow();
  const [mode, setMode] = useState<'view' | 'out' | 'in' | 'edit'>('view');

  if (item === undefined) {
    return (
      <Sheet title="Loading…" onClose={onClose}>
        <Empty>Fetching the item…</Empty>
      </Sheet>
    );
  }
  if (item === null) {
    return (
      <Sheet title="Item not found" onClose={onClose}>
        <Empty>This item no longer exists.</Empty>
      </Sheet>
    );
  }
  const open = item.history.find((loan) => loan.status === 'active') ?? null;

  return (
    <Sheet
      title={
        <span className="flex flex-col gap-1.5">
          <span className="flex items-center gap-2">
            <Tag>{item.assetTag}</Tag>
            <StatusBadge status={item.status} dueAt={open?.dueAt ?? null} now={now} />
          </span>
          <span>{item.name}</span>
        </span>
      }
      onClose={onClose}
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <Detail label="Category">{item.category}</Detail>
        <Detail label="Now at">{item.currentLocation ?? 'Unknown'}</Detail>
        <Detail label="Home">{item.homeLocation ?? 'Unknown'}</Detail>
        <Detail label="Also called">{item.aliases.join(', ') || 'No aliases'}</Detail>
      </dl>
      {item.description && <p className="text-sm text-muted">{item.description}</p>}

      {open && (
        <div className="rounded-lg border border-line bg-card px-3 py-2 text-sm">
          With <strong>{open.borrower}</strong>
          {open.destination ? ` at ${open.destination}` : ''}, due {formatDateTime(open.dueAt)} (
          <DueText dueAt={open.dueAt} now={now} />)
        </div>
      )}

      {mode === 'view' && (
        <div className="flex flex-wrap gap-2">
          {item.status === 'available' && (
            <Button variant="primary" onClick={() => setMode('out')}>
              Check out
            </Button>
          )}
          {open && (
            <Button variant="primary" onClick={() => setMode('in')}>
              Check in
            </Button>
          )}
          {me.role === 'admin' && <Button onClick={() => setMode('edit')}>Edit</Button>}
        </div>
      )}
      {mode === 'out' && <CheckOutForm itemIds={[item._id]} onDone={() => setMode('view')} />}
      {mode === 'in' && open && <CheckInForm loanIds={[open._id]} onDone={() => setMode('view')} />}
      {mode === 'edit' && <EditItem item={item} onDone={() => setMode('view')} />}

      <div>
        <SectionTitle>Loan history</SectionTitle>
        {item.history.length === 0 ? (
          <Empty>Never borrowed.</Empty>
        ) : (
          <ol className="flex flex-col gap-2 border-l-2 border-line pl-3">
            {item.history.map((loan) => (
              <li key={loan._id} className="text-sm">
                <span className="font-medium">{loan.borrower}</span>
                {loan.destination ? ` → ${loan.destination}` : ''}{' '}
                {loan.status === 'active' ? <Badge tone="on_loan">open</Badge> : <Badge tone="member">returned</Badge>}
                <span className="block text-xs text-muted">
                  {formatDateTime(loan.checkedOutAt)}
                  {loan.returnedAt ? ` to ${formatDateTime(loan.returnedAt)}` : `, due ${formatDateTime(loan.dueAt)}`} ·
                  by {loan.source}
                  {loan.conditionOnReturn ? ` · “${loan.conditionOnReturn}”` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Sheet>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

type ItemDetail = NonNullable<FunctionReturnType<typeof api.items.get>>;

function EditItem({ item, onDone }: { item: ItemDetail; onDone: () => void }) {
  const update = useMutation(api.items.update);
  const retire = useMutation(api.items.retire);
  const locations = useQuery(api.locations.list);
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category);
  const [aliases, setAliases] = useState(item.aliases.join(', '));
  const [homeLocationId, setHomeLocationId] = useState<string>(item.homeLocationId);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-card p-3">
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Category">
        <input className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)} />
      </Field>
      <Field label="Aliases people say (comma separated)">
        <input className={inputClass} value={aliases} onChange={(e) => setAliases(e.target.value)} />
      </Field>
      <Field label="Home location">
        <select className={inputClass} value={homeLocationId} onChange={(e) => setHomeLocationId(e.target.value)}>
          {locations?.map((l) => (
            <option key={l._id} value={l._id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() =>
            void run(() =>
              update({
                itemId: item._id,
                name,
                category,
                aliases: aliases.split(','),
                homeLocationId: homeLocationId as Id<'locations'>,
              }),
            )
          }
        >
          Save
        </Button>
        {item.status === 'available' && (
          <Button onClick={() => void run(() => update({ itemId: item._id, status: 'maintenance' }))}>
            Mark as in maintenance
          </Button>
        )}
        {(item.status === 'maintenance' || item.status === 'retired') && (
          <Button onClick={() => void run(() => update({ itemId: item._id, status: 'available' }))}>
            Mark as available
          </Button>
        )}
        {item.status !== 'retired' && item.status !== 'on_loan' && (
          <Button variant="danger" onClick={() => void run(() => retire({ itemId: item._id }))}>
            Retire
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
