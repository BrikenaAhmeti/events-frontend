import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, apiClient } from '../../lib/api/api-client';

type Change = { key: string; label: string; text: string | null };
export type GuestEventUpdate = {
  id: string;
  createdAt: string;
  eventName: string;
  fields: string[];
  details?: Change[];
};

function changes(update: GuestEventUpdate) {
  return update.details ?? update.fields.map(label => ({ key: label, label, text: null }));
}

function combine(current: GuestEventUpdate | null, latest: GuestEventUpdate) {
  if (!current) return latest;
  const details = new Map([...changes(current), ...changes(latest)].map(change => [change.key, change]));
  return { ...latest, details: Array.from(details.values()) };
}

function dismissedRevision(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function GuestEventNotifications({ eventId, initialUpdate }: {
  eventId: string;
  initialUpdate: GuestEventUpdate | null;
}) {
  const { t } = useTranslation('guest');
  const queryClient = useQueryClient();
  const storageKey = 'feliam:guest-update:' + eventId;
  const [dismissed, setDismissed] = useState(() => dismissedRevision(storageKey));
  const [latest, setLatest] = useState(initialUpdate);
  const [reopened, setReopened] = useState(false);
  const lastObservedId = useRef(dismissed ?? initialUpdate?.id ?? null);
  const updates = useQuery({
    queryKey: ['guest-event-updates', eventId],
    queryFn: ({ signal }) => apiClient.get<{ latestUpdate: GuestEventUpdate | null }>(
      `/guest/events/${eventId}/updates?after=${encodeURIComponent(lastObservedId.current ?? 'start')}`, signal,
    ),
    initialData: { latestUpdate: initialUpdate },
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    retry: false,
  });

  useEffect(() => {
    if (!updates.isFetchedAfterMount || updates.isError) return;
    const next = updates.data.latestUpdate;
    if (!next || next.id === lastObservedId.current) return;
    lastObservedId.current = next.id;
    setLatest(current => combine(current?.id === dismissed ? null : current, next));
    // Refresh details only. Keep the current conversation, composer and focus.
    void queryClient.invalidateQueries({ queryKey: ['guest-event', eventId] });
  }, [dismissed, eventId, queryClient, updates.data, updates.isError, updates.isFetchedAfterMount]);

  useEffect(() => {
    if (updates.error instanceof ApiError && [401, 403, 410].includes(updates.error.response.statusCode))
      void queryClient.invalidateQueries({ queryKey: ['guest-event', eventId] });
  }, [eventId, queryClient, updates.error]);

  if (!latest) return null;
  const dismiss = () => {
    setDismissed(latest.id);
    setReopened(false);
    try {
      // Store only the acknowledged revision, never event or guest details.
      localStorage.setItem(storageKey, latest.id);
    } catch {
      // Dismissal still works for the current visit when storage is disabled.
    }
  };
  const items = changes(latest);
  const labels = items.filter(item => !item.text).map(item => item.label);
  const fields = labels.slice(0, 5).join(', ');
  const preview = items.find(item => item.text)?.text ?? fields;
  const visible = reopened || latest.id !== dismissed;
  return (
    <>
      <button type="button" onClick={() => setReopened(true)} aria-expanded={visible}
        aria-label={t('viewEventUpdate', { event: latest.eventName })}
        className="mt-2 flex w-full min-w-0 items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-left text-xs text-primary hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring">
        <BellRing className="size-4 shrink-0" aria-hidden="true" />
        <span className="shrink-0 font-semibold">{t('latestEventUpdate')}</span>
        <span className="min-w-0 truncate text-foreground">{preview}</span>
        <ChevronRight className="ml-auto size-4 shrink-0" aria-hidden="true" />
      </button>
      {visible && <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4 sm:top-6">
        <aside className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-2xl border border-primary/25 bg-surface-raised p-4 shadow-xl sm:p-5" aria-label={t('eventUpdateTitle')}>
          <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary sm:grid" aria-hidden="true"><BellRing className="size-5" /></span>
          <div className="min-w-0 flex-1" role="status" aria-live="polite" aria-atomic="true">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{t('eventUpdateTitle')}</p>
            <div className="max-h-[32dvh] overflow-y-auto break-words">
              <p className="mt-1 text-sm font-semibold">{t('eventUpdateMessage', { event: latest.eventName })}</p>
              {items.map(item => item.text && <p key={item.key} className="mt-1 text-sm leading-5">{item.text}</p>)}
              {fields && <p className="mt-1 text-sm leading-5">{t('eventUpdateFields', { fields })}{labels.length > 5 ? ' ' + t('eventUpdateMore', { count: labels.length - 5 }) : ''}</p>}
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{t('eventUpdateChatHint')}</p>
            </div>
          </div>
          <button type="button" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('dismissEventUpdate')} onClick={dismiss}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </aside>
      </div>}
    </>
  );
}
