import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { dueLabel, dueState } from '../lib/format';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' };

const BUTTON_STYLES = {
  primary: 'bg-ink text-paper hover:bg-black disabled:bg-muted',
  secondary: 'bg-card text-ink border border-line hover:border-ink disabled:text-muted',
  danger: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-red-300',
  ghost: 'text-ink hover:bg-line/60 disabled:text-muted',
};

export function Button({ variant = 'secondary', className = '', ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={`min-h-11 px-4 rounded-lg text-sm font-medium transition-colors ${BUTTON_STYLES[variant]} ${className}`}
    />
  );
}

/** Asset tag, drawn like label-maker tape. */
export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block shrink-0 bg-ink text-paper font-mono text-[11px] leading-none tracking-wider px-1.5 py-1 rounded-sm">
      {children}
    </span>
  );
}

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-emerald-100 text-emerald-900',
  on_loan: 'bg-amber-100 text-amber-900',
  overdue: 'bg-red-100 text-red-900',
  soon: 'bg-amber-100 text-amber-900',
  maintenance: 'bg-slate-200 text-slate-800',
  retired: 'bg-slate-200 text-slate-500',
  pending: 'bg-amber-100 text-amber-900',
  member: 'bg-slate-200 text-slate-800',
  admin: 'bg-ink text-paper',
};

export function Badge({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span
      className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[tone] ?? ''}`}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status, dueAt, now }: { status: string; dueAt: number | null; now: number }) {
  if (status === 'on_loan' && dueAt !== null && dueAt < now) return <Badge tone="overdue">overdue</Badge>;
  return <Badge tone={status}>{status.replace('_', ' ')}</Badge>;
}

export function DueText({ dueAt, now }: { dueAt: number; now: number }) {
  const state = dueState(dueAt, now);
  const color =
    state === 'overdue' ? 'text-red-700 font-semibold' : state === 'soon' ? 'text-amber-700 font-medium' : 'text-muted';
  return <span className={color}>{dueLabel(dueAt, now)}</span>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`bg-card border border-line rounded-xl p-4 ${className}`}>{children}</section>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-xs font-semibold uppercase tracking-widest text-muted mb-2">{children}</h2>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
      {children}
    </p>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  'min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-muted focus:outline-2 focus:outline-ink';

/** Bottom sheet on phones, centred dialog on larger screens. */
export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-30 flex items-end sm:items-center justify-center bg-ink/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="bg-paper w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-4 flex flex-col gap-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="text-lg font-semibold leading-tight">{title}</div>
          <Button variant="ghost" onClick={onClose} aria-label="Close" className="px-3 -mr-2 -mt-2">
            ✕
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted py-2">{children}</p>;
}

export function MicIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
