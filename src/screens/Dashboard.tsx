import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { useApp } from '../lib/app';
import { formatDateTime, timeAgo } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Card, DueText, Empty, SectionTitle, Tag } from '../components/ui';

const EVENT_TEXT: Record<string, string> = {
  check_out: 'checked out',
  check_in: 'returned',
  item_added: 'added',
  item_edited: 'edited',
  reminder_sent: 'was reminded about',
  overdue: 'is overdue with',
};

export function Dashboard() {
  const { go, openItem } = useApp();
  const items = useQuery(api.items.list);
  const loans = useQuery(api.loans.active);
  const events = useQuery(api.events.recent);
  const now = useNow();

  const overdue = loans?.filter((loan) => loan.dueAt < now) ?? [];
  const counts = [
    { label: 'Available', value: items?.filter((i) => i.status === 'available').length, tone: 'text-emerald-800' },
    { label: 'On loan', value: loans?.length, tone: 'text-amber-800' },
    {
      label: 'Overdue',
      value: loans ? overdue.length : undefined,
      tone: overdue.length > 0 ? 'text-red-700' : 'text-ink',
    },
  ];

  const byPerson = new Map<string, NonNullable<typeof loans>>();
  for (const loan of loans ?? []) {
    byPerson.set(loan.borrower, [...(byPerson.get(loan.borrower) ?? []), loan]);
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        {counts.map((count) => (
          <Card key={count.label} className="text-center !p-3">
            <div className={`text-3xl font-semibold tabular-nums ${count.tone}`}>{count.value ?? '–'}</div>
            <div className="text-xs text-muted mt-1">{count.label}</div>
          </Card>
        ))}
      </div>

      <button onClick={() => go('ask')} className="rounded-xl bg-ink text-paper px-4 py-3 text-left hover:bg-black">
        <span className="block text-sm font-medium">Taking or returning something?</span>
        <span className="block text-xs text-paper/70">
          Say it or type it: “I’m taking the Jetson Orin to Zuidhorst until Friday.”
        </span>
      </button>

      {overdue.length > 0 && (
        <Card className="!border-red-300 !bg-red-50">
          <SectionTitle>Overdue</SectionTitle>
          <ul className="flex flex-col gap-2">
            {overdue.map((loan) => (
              <li key={loan._id}>
                <button className="w-full text-left flex items-center gap-2" onClick={() => openItem(loan.itemId)}>
                  <Tag>{loan.assetTag}</Tag>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium">{loan.itemName}</span>
                    <span className="block text-xs">
                      {loan.borrower} · <DueText dueAt={loan.dueAt} now={now} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <SectionTitle>Who has what</SectionTitle>
        {loans === undefined ? (
          <Empty>Loading…</Empty>
        ) : loans.length === 0 ? (
          <Empty>Everything is in the lab.</Empty>
        ) : (
          <div className="flex flex-col gap-4">
            {[...byPerson.entries()].map(([person, personLoans]) => (
              <div key={person}>
                <div className="text-sm font-semibold mb-1">
                  {person} <span className="text-muted font-normal">· {personLoans.length}</span>
                </div>
                <ul className="flex flex-col gap-2">
                  {personLoans.map((loan) => (
                    <li key={loan._id}>
                      <button
                        className="w-full text-left flex items-center gap-2"
                        onClick={() => openItem(loan.itemId)}
                      >
                        <Tag>{loan.assetTag}</Tag>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm">{loan.itemName}</span>
                          <span className="block text-xs text-muted" title={formatDateTime(loan.dueAt)}>
                            {loan.destination ? `${loan.destination} · ` : ''}
                            <DueText dueAt={loan.dueAt} now={now} />
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Recent activity</SectionTitle>
        {events === undefined ? (
          <Empty>Loading…</Empty>
        ) : events.length === 0 ? (
          <Empty>No activity yet.</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {events.slice(0, 12).map((event) => (
              <li key={event._id} className="text-sm flex items-baseline gap-2">
                <span className="flex-1 min-w-0">
                  <strong>{event.actor}</strong> {EVENT_TEXT[event.type] ?? event.type}{' '}
                  {event.itemId ? (
                    <button
                      className="underline decoration-line underline-offset-2 hover:decoration-ink"
                      onClick={() => openItem(event.itemId!)}
                    >
                      {event.itemName}
                    </button>
                  ) : (
                    'an item'
                  )}
                  {event.note && event.type !== 'reminder_sent' ? (
                    <span className="text-muted"> ({event.note})</span>
                  ) : null}
                </span>
                <span className="text-xs text-muted shrink-0">{timeAgo(event.at, now)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
