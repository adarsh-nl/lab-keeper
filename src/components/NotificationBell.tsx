import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { timeAgo } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Button, Empty, Sheet } from './ui';

export function NotificationBell() {
  const notifications = useQuery(api.notifications.mine);
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const [open, setOpen] = useState(false);
  const now = useNow();
  const unread = notifications?.filter((n) => !n.read).length ?? 0;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative h-11 w-11 rounded-lg hover:bg-line/60 flex items-center justify-center"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <Sheet title="Notifications" onClose={() => setOpen(false)}>
          {notifications === undefined ? (
            <Empty>Loading…</Empty>
          ) : notifications.length === 0 ? (
            <Empty>Nothing yet. Reminders about your loans show up here.</Empty>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {notifications.map((n) => (
                  <li key={n._id}>
                    <button
                      onClick={() => !n.read && void markRead({ notificationId: n._id })}
                      className={`w-full text-left rounded-lg border px-3 py-2 ${
                        n.read ? 'border-line bg-card text-muted' : 'border-amber-300 bg-amber-50'
                      }`}
                    >
                      <span className="block text-sm">{n.message}</span>
                      <span className="block text-xs text-muted mt-0.5">
                        {timeAgo(n.createdAt, now)}
                        {!n.read && ' · tap to mark read'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {unread > 0 && <Button onClick={() => void markAllRead({})}>Mark all read</Button>}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
