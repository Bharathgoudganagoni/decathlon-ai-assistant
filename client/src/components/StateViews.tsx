import React from 'react';
import { AlertTriangle, Inbox } from 'lucide-react';

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="animate-pulse space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 w-full rounded-lg bg-slate-200/70" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-500">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50/50 px-6 py-10 text-center">
      <AlertTriangle className="mb-2 h-6 w-6 text-red-600" />
      <p className="text-sm font-medium text-red-900">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-red-700 ring-1 ring-red-200 hover:bg-red-50"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

const BADGE_STYLES: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  OPEN: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  SENT: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  GOOD: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  ANSWERED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  PENDING: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  PROCESSING: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  INACTIVE: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  CLOSED: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  FAILED: 'bg-red-50 text-red-700 ring-red-600/20',
  BAD: 'bg-red-50 text-red-700 ring-red-600/20',
  ORDER: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  GENERAL: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  GLOBAL: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  STORE: 'bg-slate-100 text-slate-700 ring-slate-500/20'
};

export function StatusBadge({ label, variant }: { label: string; variant?: string }) {
  const key = (variant || label).toUpperCase();
  const cls = BADGE_STYLES[key] || 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}
    >
      {label}
    </span>
  );
}
