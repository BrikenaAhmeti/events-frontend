import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, apiClient } from '../../lib/api/api-client';

export type GuestEventUpdate = {
  id: string;
  createdAt: string;
  eventName: string;
  fields: string[];
};

export function GuestEventNotifications({ eventId, initialUpdate }: {
  eventId: string;
  initialUpdate: GuestEventUpdate | null;
}) {
  const { t } = useTranslation('guest');
  const queryClient = useQueryClient();
  const lastObservedId = useRef(initialUpdate?.id ?? null);
  const [notification, setNotification] = useState<GuestEventUpdate | null>(null);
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
    // A new page starts from its current revision; cached updates and past changes are not banners.
    if (!updates.isFetchedAfterMount) return;
    const latest = updates.data.latestUpdate;
    if (!latest || latest.id === lastObservedId.current) return;
    lastObservedId.current = latest.id;
    setNotification((current) => ({
      ...latest,
      fields: [...new Set([...(current?.fields ?? []), ...latest.fields])],
    }));
    // Refresh only event details. Never invalidate history or reset the running chat.
    void queryClient.invalidateQueries({ queryKey: ['guest-event', eventId] });
  }, [eventId, queryClient, updates.data, updates.isFetchedAfterMount]);

  useEffect(() => {
    if (updates.error instanceof ApiError && [401, 403, 410].includes(updates.error.response.statusCode))
      void queryClient.invalidateQueries({ queryKey: ['guest-event', eventId] });
  }, [eventId, queryClient, updates.error]);

  if (!notification) return null;
  const fields = notification.fields.slice(0, 5).join(', ');
  const remaining = notification.fields.length - 5;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4 sm:top-6">
      <aside className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-2xl border border-primary/25 bg-surface-raised p-4 shadow-xl sm:p-5" aria-label={t('eventUpdateTitle')}>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true"><BellRing className="size-5" /></span>
        <div className="min-w-0 flex-1" role="status" aria-live="polite" aria-atomic="true">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{t('eventUpdateTitle')}</p>
          <p className="mt-1 break-words text-sm font-semibold">{t('eventUpdateMessage', { event: notification.eventName })}</p>
          {fields && <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{t('eventUpdateFields', { fields })}{remaining > 0 ? ` ${t('eventUpdateMore', { count: remaining })}` : ''}</p>}
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{t('eventUpdateChatHint')}</p>
        </div>
        <button type="button" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('dismissEventUpdate')} onClick={() => setNotification(null)}>
          <X className="size-4" aria-hidden="true" />
        </button>
      </aside>
    </div>
  );
}
