export function BarComparisonChart({
  title,
  items,
  emptyLabel = 'No activity recorded yet'
}: {
  title: string;
  items: Array<{ label: string; primary: number; secondary?: number }>;
  emptyLabel?: string;
}) {
  const maxVal = Math.max(
    1,
    ...items.map((item) => Math.max(item.primary, item.secondary ?? 0))
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-6 text-center text-sm text-slate-500">{emptyLabel}</p>
      ) : (
        <div className="mt-4 space-y-3">
          {items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">{item.label}</span>
                <span className="text-slate-500">
                  {item.primary}
                  {item.secondary !== undefined ? ` / ${item.secondary}` : ''}
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all"
                  style={{ width: `${Math.round((item.primary / maxVal) * 100)}%` }}
                />
              </div>
              {item.secondary !== undefined ? (
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-red-500 transition-all"
                    style={{ width: `${Math.round((item.secondary / maxVal) * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
