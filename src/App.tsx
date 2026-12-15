import { useState } from 'react';
import { Authenticated, Unauthenticated, useQuery } from 'convex/react';
import { useAuth } from '@workos-inc/authkit-react';
import { api } from '../convex/_generated/api';

const dueFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Amsterdam',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export default function App() {
  return (
    <>
      <header className="sticky top-0 z-10 bg-light dark:bg-dark p-4 border-b-2 border-slate-200 dark:border-slate-800 flex flex-row justify-between items-center">
        <span className="font-bold">Lab Keeper</span>
        <AuthButton />
      </header>
      <main className="p-4 sm:p-8 flex flex-col gap-8">
        <Authenticated>
          <Inventory />
        </Authenticated>
        <Unauthenticated>
          <div className="flex flex-col gap-4 max-w-sm mx-auto text-center">
            <h1 className="text-3xl font-bold">Lab Keeper</h1>
            <p>Who has what in the lab, and when it is due back. Sign in to see the inventory.</p>
            <AuthButton />
          </div>
        </Unauthenticated>
      </main>
    </>
  );
}

function AuthButton() {
  const { user, signIn, signOut } = useAuth();
  const className = 'bg-dark dark:bg-light text-light dark:text-dark text-sm px-4 py-2 rounded-md border-2';

  if (user) {
    return (
      <button onClick={() => signOut()} className={className}>
        Sign out
      </button>
    );
  }

  return (
    <button onClick={() => void signIn()} className={className}>
      Sign in
    </button>
  );
}

function Inventory() {
  const items = useQuery(api.items.list);
  const [now] = useState(() => Date.now());

  if (items === undefined) {
    return <p className="mx-auto">Loading inventory…</p>;
  }

  if (items.length === 0) {
    return (
      <p className="mx-auto">
        No items yet. Load the demo inventory with <code className="font-mono">npx convex run seed:run</code>.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto max-w-5xl w-full mx-auto">
      <table className="w-full text-sm text-left">
        <thead className="border-b-2 border-slate-200 dark:border-slate-800">
          <tr>
            <th className="p-2">Tag</th>
            <th className="p-2">Item</th>
            <th className="p-2">Category</th>
            <th className="p-2">Status</th>
            <th className="p-2">Location</th>
            <th className="p-2">Holder</th>
            <th className="p-2">Due</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const overdue = item.dueAt !== null && item.dueAt < now;
            return (
              <tr key={item._id} className="border-b border-slate-200 dark:border-slate-800">
                <td className="p-2 font-mono">{item.assetTag}</td>
                <td className="p-2">{item.name}</td>
                <td className="p-2">{item.category}</td>
                <td className="p-2">
                  <StatusBadge status={overdue ? 'overdue' : item.status} />
                </td>
                <td className="p-2">{item.location ?? '—'}</td>
                <td className="p-2">{item.holder ?? '—'}</td>
                <td className="p-2">{item.dueAt === null ? '—' : dueFormat.format(item.dueAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-green-100 text-green-900',
  on_loan: 'bg-amber-100 text-amber-900',
  overdue: 'bg-red-100 text-red-900',
  maintenance: 'bg-slate-200 text-slate-900',
  retired: 'bg-slate-200 text-slate-900',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[status] ?? ''}`}>
      {status.replace('_', ' ')}
    </span>
  );
}
