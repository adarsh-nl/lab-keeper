import { useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { useApp } from '../lib/app';
import { useNow } from '../lib/useNow';
import { DueText, Empty, StatusBadge, Tag, inputClass } from '../components/ui';

type Filter = 'all' | 'available' | 'on_loan' | 'overdue';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'available', label: 'Available' },
  { id: 'on_loan', label: 'On loan' },
  { id: 'overdue', label: 'Overdue' },
];

export function Inventory() {
  const { openItem } = useApp();
  const items = useQuery(api.items.list);
  const now = useNow();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (items ?? []).filter((item) => {
    if (filter === 'available' && item.status !== 'available') return false;
    if (filter === 'on_loan' && item.status !== 'on_loan') return false;
    if (filter === 'overdue' && !(item.dueAt !== null && item.dueAt < now)) return false;
    if (filter === 'all' && item.status === 'retired' && words.length === 0) return false;
    const haystack = [item.name, item.assetTag, item.category, item.holder ?? '', item.location ?? '', ...item.aliases]
      .join(' ')
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });

  return (
    <>
      <input
        type="search"
        className={inputClass}
        placeholder="Search by name, tag, category, person or place"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search inventory"
      />
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            onClick={() => setFilter(entry.id)}
            aria-pressed={filter === entry.id}
            className={`min-h-9 px-3 rounded-full text-sm font-medium border whitespace-nowrap ${
              filter === entry.id ? 'bg-ink text-paper border-ink' : 'bg-card border-line hover:border-ink'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {items === undefined ? (
        <Empty>Loading inventory…</Empty>
      ) : items.length === 0 ? (
        <Empty>
          No items yet. An admin can add them, or load the demo inventory with{' '}
          <code className="font-mono">npx convex run seed:run</code>.
        </Empty>
      ) : shown.length === 0 ? (
        <Empty>Nothing matches.</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => (
            <li key={item._id}>
              <button
                onClick={() => openItem(item._id)}
                className="w-full text-left bg-card border border-line hover:border-ink rounded-xl px-3 py-2.5 flex items-center gap-3"
              >
                <Tag>{item.assetTag}</Tag>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">{item.name}</span>
                  <span className="block text-xs text-muted">
                    {item.category} · {item.holder ? `${item.holder} · ` : ''}
                    {item.location ?? 'Unknown location'}
                    {item.dueAt !== null && (
                      <>
                        {' · '}
                        <DueText dueAt={item.dueAt} now={now} />
                      </>
                    )}
                  </span>
                </span>
                <StatusBadge status={item.status} dueAt={item.dueAt} now={now} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
