import React from 'react';

export function MetricCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'default'
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'blue' | 'emerald' | 'amber' | 'red';
}) {
  const iconWrap =
    tone === 'blue'
      ? 'bg-blue-50 text-blue-600'
      : tone === 'emerald'
        ? 'bg-emerald-50 text-emerald-600'
        : tone === 'amber'
          ? 'bg-amber-50 text-amber-600'
          : tone === 'red'
            ? 'bg-red-50 text-red-600'
            : 'bg-slate-100 text-slate-700';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
          {subtext ? <p className="mt-1 text-xs text-slate-500">{subtext}</p> : null}
        </div>
        {Icon ? (
          <div className={`rounded-lg p-2.5 ${iconWrap}`}>
            <Icon className="h-5 w-5" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
