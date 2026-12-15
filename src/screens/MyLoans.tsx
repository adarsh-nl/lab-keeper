import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { useApp } from '../lib/app';
import { errorMessage, formatDateTime } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Button, DueText, Empty, ErrorNote, Tag } from '../components/ui';

export function MyLoans() {
  const { go, openItem } = useApp();
  const loans = useQuery(api.loans.mine);
  const checkIn = useMutation(api.loans.checkIn);
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const giveBack = async (loanIds: Id<'loans'>[], key: string) => {
    setBusy(key);
    setError(null);
    try {
      await checkIn({ loanIds });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (loans === undefined) return <Empty>Loading your loans…</Empty>;
  if (loans.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-xl font-semibold tracking-tight">You have nothing on loan.</h1>
        <Button variant="primary" onClick={() => go('ask')}>
          Check something out
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">
          You have {loans.length} item{loans.length === 1 ? '' : 's'}
        </h1>
        {loans.length > 1 && (
          <Button
            disabled={busy !== null}
            onClick={() =>
              void giveBack(
                loans.map((l) => l._id),
                'all',
              )
            }
          >
            {busy === 'all' ? 'Returning…' : 'Return all'}
          </Button>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <ul className="flex flex-col gap-2">
        {loans.map((loan) => (
          <li key={loan._id} className="bg-card border border-line rounded-xl px-3 py-2.5 flex items-center gap-3">
            <button className="flex-1 min-w-0 text-left flex items-center gap-3" onClick={() => openItem(loan.itemId)}>
              <Tag>{loan.assetTag}</Tag>
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{loan.itemName}</span>
                <span className="block text-xs text-muted truncate">
                  {loan.destination ? `${loan.destination} · ` : ''}due {formatDateTime(loan.dueAt)} ·{' '}
                  <DueText dueAt={loan.dueAt} now={now} />
                </span>
              </span>
            </button>
            <Button variant="primary" disabled={busy !== null} onClick={() => void giveBack([loan._id], loan._id)}>
              {busy === loan._id ? '…' : 'Return'}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
