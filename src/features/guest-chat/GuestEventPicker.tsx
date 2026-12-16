import { CalendarDays, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export type GuestChatEvent = {
  id: string;
  name: string;
  startAt: string | null;
  timezone: string | null;
  venue: string | null;
  organizerName: string | null;
  accessClosesAt?: string;
};

export function guestEventLabel(event: GuestChatEvent) {
  const date = event.startAt && new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZoneName: 'short', timeZone: event.timezone || 'UTC',
  }).format(new Date(event.startAt));
  return [event.name, date, event.venue || event.organizerName].filter(Boolean).join(' · ');
}

export function GuestEventPicker({ events, selected, onChange, disabled }: {
  events: GuestChatEvent[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation('concierge');
  const current = events[0];
  if (!current) return null;
  const all = selected.length === events.length;
  return (
    <details className="group mt-2 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-1 font-semibold text-primary">
        <CalendarDays className="size-4 shrink-0" />
        <span className="min-w-0 truncate">{selected.length === 1
          ? t('askingAbout', { name: current.name }) : t('askingAboutMany', { count: selected.length })}</span>
        <ChevronDown className="ml-auto size-4 shrink-0 group-open:rotate-180" />
      </summary>
      <div className="max-h-48 overflow-y-auto pt-1">
        <p className="text-xs leading-5 text-muted-foreground">{t('chooseEventsHint')}</p>
        <button type="button" disabled={disabled} className="py-2 text-xs font-semibold text-primary underline"
          onClick={() => onChange(all ? [] : events.slice(1).map(event => event.id))}>
          {all ? t('currentEventOnly') : t('selectAllEvents')}
        </button>
        {events.map((event, index) => (
          <div key={event.id} className="flex items-center gap-3 border-t border-border py-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 leading-5">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={disabled || index === 0}
                checked={selected.includes(event.id)}
                onChange={e => onChange(e.target.checked ? [...selected.slice(1), event.id]
                  : selected.slice(1).filter(id => id !== event.id))} />
              <span className="break-words">{guestEventLabel(event)}</span>
            </label>
            {index > 0 && !disabled && <Link to={`/guest/events/${event.id}`}
              aria-label={t('openEventChat', { name: guestEventLabel(event) })}
              className="shrink-0 text-xs font-semibold text-primary underline">{t('openChat')}</Link>}
          </div>
        ))}
      </div>
    </details>
  );
}
