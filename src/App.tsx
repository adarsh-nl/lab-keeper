import { useCallback, useEffect, useMemo, useState } from 'react';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { useAuth } from '@workos-inc/authkit-react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { AppContext, type Me, type Tab } from './lib/app';
import { Button, MicIcon } from './components/ui';
import { NotificationBell } from './components/NotificationBell';
import { ItemSheet } from './components/ItemSheet';
import { Dashboard } from './screens/Dashboard';
import { Command } from './screens/Command';
import { Inventory } from './screens/Inventory';
import { MyLoans } from './screens/MyLoans';
import { Admin } from './screens/Admin';

export default function App() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <Splash label="Loading…" />;
  if (!isAuthenticated) return <SignIn />;
  return <SignedIn />;
}

function Splash({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <p className="text-muted">{label}</p>
      {children}
    </main>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <span className="bg-label text-ink font-mono text-xs font-bold tracking-widest px-2 py-1.5 rounded-sm">LAB</span>
      <span className="text-xl font-semibold tracking-tight">Keeper</span>
    </div>
  );
}

function SignIn() {
  const { signIn } = useAuth();
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center gap-6 p-6 text-center">
      <Logo />
      <div className="max-w-sm flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Say it, and the lab knows.</h1>
        <p className="text-muted">
          Check shared hardware in and out with one sentence, and see who has what, where it is and what is overdue.
        </p>
      </div>
      <Button variant="primary" className="px-8" onClick={() => void signIn()}>
        Sign in
      </Button>
      <p className="text-xs text-muted">For group members. Sign-in by WorkOS AuthKit.</p>
    </main>
  );
}

function SignedIn() {
  const { user, signOut } = useAuth();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  const [failed, setFailed] = useState(false);

  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ');
  const email = user?.email;
  useEffect(() => {
    store({ ...(name ? { name } : {}), ...(email ? { email } : {}) }).catch(() => setFailed(true));
  }, [store, name, email]);

  if (failed) {
    return (
      <Splash label="We could not set up your account. Please try signing in again.">
        <Button onClick={() => signOut()}>Sign out</Button>
      </Splash>
    );
  }
  if (me === undefined || me === null) return <Splash label="Setting up your account…" />;
  if (me.role === 'pending') {
    return (
      <Splash label="">
        <h1 className="text-2xl font-semibold tracking-tight">Ask the inventory keeper for access.</h1>
        <p className="text-muted max-w-sm">
          You are signed in as {me.name}, but you are not a group member yet. This page updates by itself once an admin
          lets you in.
        </p>
        <Button onClick={() => signOut()}>Sign out</Button>
      </Splash>
    );
  }
  return <Shell me={me} onSignOut={() => signOut()} />;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Dashboard' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'ask', label: 'Ask' },
  { id: 'mine', label: 'My loans' },
  { id: 'admin', label: 'Admin' },
];

function tabFromHash(): Tab {
  const hash = window.location.hash.replace('#', '');
  return TABS.some((tab) => tab.id === hash) ? (hash as Tab) : 'home';
}

function Shell({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [openItemId, setOpenItemId] = useState<Id<'items'> | null>(null);

  const go = useCallback((next: Tab) => {
    window.location.hash = next;
    setTab(next);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const context = useMemo(() => ({ me, go, openItem: setOpenItemId }), [me, go]);
  const tabs = TABS.filter((entry) => entry.id !== 'admin' || me.role === 'admin');
  const current = tab === 'admin' && me.role !== 'admin' ? 'home' : tab;

  return (
    <AppContext.Provider value={context}>
      <header className="sticky top-0 z-20 bg-paper/95 backdrop-blur border-b border-line">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <button onClick={() => go('home')} aria-label="Lab Keeper home">
            <Logo />
          </button>
          <div className="flex items-center gap-1">
            <NotificationBell />
            <Button variant="ghost" className="px-3" onClick={onSignOut} title={`Signed in as ${me.name}`}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 pb-28 flex flex-col gap-5">
        {current === 'home' && <Dashboard />}
        {current === 'ask' && <Command />}
        {current === 'inventory' && <Inventory />}
        {current === 'mine' && <MyLoans />}
        {current === 'admin' && <Admin />}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-20 bg-card border-t border-line pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-3xl mx-auto flex items-stretch justify-around px-1">
          {tabs.map((entry) => {
            const active = entry.id === current;
            if (entry.id === 'ask') {
              return (
                <button
                  key={entry.id}
                  onClick={() => go('ask')}
                  aria-current={active ? 'page' : undefined}
                  className="-mt-5 mx-1 h-16 w-16 shrink-0 rounded-full bg-label hover:bg-label-dark border-4 border-paper text-ink text-xs font-bold flex flex-col items-center justify-center shadow-md"
                >
                  <MicIcon className="h-6 w-6" />
                  <span className="sr-only">Ask or say a command</span>
                </button>
              );
            }
            return (
              <button
                key={entry.id}
                onClick={() => go(entry.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex-1 min-h-14 px-1 text-xs font-medium border-t-2 -mt-px ${
                  active ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      </nav>

      {openItemId && <ItemSheet itemId={openItemId} onClose={() => setOpenItemId(null)} />}
    </AppContext.Provider>
  );
}
