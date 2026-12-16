import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Plus, Save, Trash2 } from 'lucide-react';
import { ErrorState, LoadingSkeleton, StatusBadge } from '../../components/StateViews';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { StoreOpenStatus, WeekdayKey, WeeklyOpeningHours } from '../../types';

const DAYS: Array<{ key: WeekdayKey; label: string }> = [
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
  { key: 'saturday', label: 'Saturday' },
  { key: 'sunday', label: 'Sunday' }
];

const DEFAULT_HOURS: WeeklyOpeningHours = {
  monday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  tuesday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  wednesday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  thursday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  friday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  saturday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  sunday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] }
};

interface SettingsResponse {
  store: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    city: string | null;
    timezone: string;
    openingHours: WeeklyOpeningHours;
  };
  exceptions: Array<{
    id: string;
    exceptionDate: string;
    isClosed: boolean;
    openingHours: { isClosed: boolean; periods: Array<{ open: string; close: string }> } | null;
    reason: string | null;
  }>;
  currentStatus: StoreOpenStatus;
}

export function StoreSettingsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [openingHours, setOpeningHours] = useState<WeeklyOpeningHours>(DEFAULT_HOURS);

  const [exDate, setExDate] = useState('');
  const [exClosed, setExClosed] = useState(true);
  const [exOpen, setExOpen] = useState('10:00');
  const [exClose, setExClose] = useState('18:00');
  const [exReason, setExReason] = useState('');

  const query = useQuery({
    queryKey: ['store-settings'],
    queryFn: () => apiRequest<SettingsResponse>('/api/store-settings')
  });

  useEffect(() => {
    if (query.data?.store) {
      setName(query.data.store.name);
      setAddress(query.data.store.address ?? '');
      setCity(query.data.store.city ?? '');
      setTimezone(query.data.store.timezone);
      setOpeningHours({
        ...DEFAULT_HOURS,
        ...(query.data.store.openingHours || {})
      });
    }
  }, [query.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/store-settings', {
        method: 'PATCH',
        body: JSON.stringify({ name, address: address || null, city: city || null, timezone, openingHours })
      }),
    onSuccess: () => {
      showToast('Store settings saved', 'success');
      void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const addExceptionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/store-settings/exceptions', {
        method: 'POST',
        body: JSON.stringify({
          exceptionDate: exDate,
          isClosed: exClosed,
          openingHours: exClosed ? null : { isClosed: false, periods: [{ open: exOpen, close: exClose }] },
          reason: exReason || null
        })
      }),
    onSuccess: () => {
      showToast('Holiday / special hours saved', 'success');
      setExDate('');
      setExReason('');
      void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  const deleteExceptionMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/store-settings/exceptions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('Exception removed', 'success');
      void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
    },
    onError: (err: Error) => showToast(err.message, 'error')
  });

  if (query.isLoading) return <LoadingSkeleton rows={6} />;
  if (query.isError) {
    return <ErrorState message={(query.error as Error).message} onRetry={() => query.refetch()} />;
  }

  const status = query.data!.currentStatus;
  const exceptions = query.data!.exceptions;

  return (
    <div className="space-y-6">
      {/* Live Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <Clock className="h-5 w-5 text-blue-600" />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Live Store Status ({status.currentLocalDate} {status.currentLocalTime} · {status.timezone})
            </p>
            <p className="text-xs text-slate-500">
              {status.isOpen
                ? 'Customers see this store as currently open.'
                : `Store is currently closed. Next opening: ${status.nextOpeningLabel ?? 'N/A'}`}
            </p>
          </div>
        </div>
        <StatusBadge
          label={status.isOpen ? 'OPEN' : 'CLOSED'}
          variant={status.isOpen ? 'ACTIVE' : 'PENDING'}
        />
      </div>

      {/* Store Details + Weekly Schedule */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-base font-semibold text-slate-900">Store Details & Weekly Hours</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">Store Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Timezone (IANA)</label>
            <input
              required
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Asia/Kolkata"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Weekly Opening Hours</h3>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {DAYS.map(({ key, label }) => {
              const day = openingHours[key] ?? { isClosed: true, periods: [] };
              const periods = Array.isArray(day.periods) ? day.periods : [];
              const firstPeriod = periods[0] || { open: '10:00', close: '21:00' };
              const isDayClosed = Boolean(day.isClosed) || periods.length === 0;
              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-[140px]">
                    <input
                      type="checkbox"
                      checked={!isDayClosed}
                      onChange={(e) =>
                        setOpeningHours((prev) => ({
                          ...prev,
                          [key]: {
                            isClosed: !e.target.checked,
                            periods: e.target.checked
                              ? periods.length > 0
                                ? periods
                                : [{ open: '10:00', close: '21:00' }]
                              : []
                          }
                        }))
                      }
                    />
                    <span className="font-medium text-slate-800">{label}</span>
                  </div>

                  {isDayClosed ? (
                    <span className="text-xs font-medium text-slate-400">Closed</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={firstPeriod.open}
                        onChange={(e) =>
                          setOpeningHours((prev) => ({
                            ...prev,
                            [key]: {
                              isClosed: false,
                              periods: [{ open: e.target.value, close: firstPeriod.close }]
                            }
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                      />
                      <span className="text-slate-400">to</span>
                      <input
                        type="time"
                        value={firstPeriod.close}
                        onChange={(e) =>
                          setOpeningHours((prev) => ({
                            ...prev,
                            [key]: {
                              isClosed: false,
                              periods: [{ open: firstPeriod.open, close: e.target.value }]
                            }
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Special Hours & Holiday Closures */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Holiday Closures & Special Hours
          </h3>
          <p className="text-sm text-slate-500">
            Override weekly opening hours for specific dates (holidays, inventory days, special events).
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            addExceptionMutation.mutate();
          }}
          className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-12 sm:items-end"
        >
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700">Date</label>
            <input
              type="date"
              required
              value={exDate}
              onChange={(e) => setExDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
              <input
                type="checkbox"
                checked={exClosed}
                onChange={(e) => setExClosed(e.target.checked)}
              />
              Closed all day
            </label>
          </div>
          {!exClosed ? (
            <div className="flex items-center gap-1.5 sm:col-span-3">
              <input
                type="time"
                value={exOpen}
                onChange={(e) => setExOpen(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
              <span>–</span>
              <input
                type="time"
                value={exClose}
                onChange={(e) => setExClose(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
            </div>
          ) : null}
          <div className={exClosed ? 'sm:col-span-5' : 'sm:col-span-2'}>
            <label className="block text-xs font-medium text-slate-700">Reason</label>
            <input
              value={exReason}
              onChange={(e) => setExReason(e.target.value)}
              placeholder="e.g., Public Holiday"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={addExceptionMutation.isPending}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Override
            </button>
          </div>
        </form>

        {exceptions.length > 0 ? (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {exceptions.map((ex) => (
              <div
                key={ex.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-medium text-slate-900">
                    {ex.exceptionDate.slice(0, 10)}
                  </span>{' '}
                  <StatusBadge
                    label={ex.isClosed ? 'Closed' : 'Special Hours'}
                    variant={ex.isClosed ? 'PENDING' : 'OPEN'}
                  />
                  {ex.reason ? (
                    <span className="ml-2 text-xs text-slate-500">{ex.reason}</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => deleteExceptionMutation.mutate(ex.id)}
                  className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
