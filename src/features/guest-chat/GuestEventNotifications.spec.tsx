import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { server } from '../../test/server';
import { GuestEventNotifications, type GuestEventUpdate } from './GuestEventNotifications';

const endpoint = 'http://localhost:3000/api/v1/guest/events/event-a/updates';
const original: GuestEventUpdate = { id: 'update-before-open', eventName: 'Leadership Forum', createdAt: '2027-10-12T08:00:00Z', fields: ['Venue'] };

function mount(client: QueryClient, initialUpdate: GuestEventUpdate | null = original) {
  return render(<QueryClientProvider client={client}>
    <GuestEventNotifications eventId="event-a" initialUpdate={initialUpdate} />
    <textarea aria-label="Draft message" />
  </QueryClientProvider>);
}

describe('GuestEventNotifications', () => {
  it('polls for changes, preserves typing and focus, and stays visible until explicitly closed', async () => {
    let latest = original;
    const requests = vi.fn(() => HttpResponse.json({ latestUpdate: latest }));
    server.use(http.get(endpoint, requests));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = mount(client);
    try {
      await waitFor(() => expect(requests).toHaveBeenCalledOnce());
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(screen.getByRole('complementary', { name: 'Event update' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss event update' }));
      await userEvent.type(screen.getByLabelText('Draft message'), 'Where should I go next?');
      latest = { ...original, id: 'update-new', fields: ['Venue', 'Start date and time'] };
      expect(await screen.findByText('The event creator has updated Leadership Forum.', {}, { timeout: 7_000 })).toBeInTheDocument();
      expect(screen.getByLabelText('Draft message')).toHaveValue('Where should I go next?');
      expect(screen.getByLabelText('Draft message')).toHaveFocus();
      expect(screen.getByText('Changed: Venue, Start date and time.')).toBeInTheDocument();

      await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
      expect(screen.getByRole('button', { name: 'Dismiss event update' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss event update' }));
      await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
      expect(screen.queryByRole('complementary', { name: 'Event update' })).not.toBeInTheDocument();
      latest = { ...latest, id: 'update-later', fields: ['Parking'] };
      await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
      expect(await screen.findByText('Changed: Parking.')).toBeInTheDocument();
    } finally {
      view.unmount();
      client.clear();
    }
  }, 12_000);

  it('combines changes and only hides an acknowledged revision after a reload', async () => {
    let latest = original;
    const requestedRevisions: Array<string | null> = [];
    server.use(http.get(endpoint, ({ request }) => {
      requestedRevisions.push(new URL(request.url).searchParams.get('after'));
      return HttpResponse.json({ latestUpdate: latest });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    localStorage.setItem('feliam:guest-update:event-a', original.id);
    let view = mount(client);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    latest = { ...original, id: 'update-new', fields: ['Wi-Fi'] };
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    expect(await screen.findByText('Changed: Wi-Fi.')).toBeInTheDocument();
    latest = { ...original, id: 'update-later', fields: ['Parking'] };
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    expect(await screen.findByText('Changed: Wi-Fi, Parking.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss event update' }));
    view.unmount();
    view = mount(client, latest);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole('complementary', { name: 'Event update' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'View the latest update for Leadership Forum' }));
    expect(screen.getByText('Changed: Parking.')).toBeInTheDocument();
    expect(requestedRevisions).toEqual([original.id, original.id, 'update-new', latest.id]);
    view.unmount();
    client.clear();
  });

  it('shows a missed schedule edit on return and replaces superseded room instructions', async () => {
    localStorage.setItem('feliam:guest-update:event-a', original.id);
    const moved = (id: string, room: string) => ({
      ...original, id, fields: ['Schedule: Dinner'],
      details: [{ key: 'dinner', label: 'Schedule: Dinner', text: 'Dinner has moved to ' + room + '.' }],
    });
    let latest = moved('one', 'West Hall');
    server.use(http.get(endpoint, () => HttpResponse.json({ latestUpdate: latest })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = mount(client, latest);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const banner = screen.getByRole('complementary', { name: 'Event update' });
    expect(banner).toHaveTextContent('Dinner has moved to West Hall.');
    latest = moved('two', 'River Lounge');
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    await waitFor(() => expect(banner).toHaveTextContent('Dinner has moved to River Lounge.'));
    expect(document.body).not.toHaveTextContent('West Hall');
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss event update' }));
    expect(screen.getByRole('button', { name: /View the latest update/ })).toHaveTextContent('River Lounge');
    expect(localStorage.getItem('feliam:guest-update:event-a')).toBe('two');
    view.unmount();
    client.clear();
  });

  it('keeps an existing banner and draft through a temporary update-check failure', async () => {
    let latest: GuestEventUpdate | null = null;
    let unavailable = false;
    server.use(http.get(endpoint, () => unavailable ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({ latestUpdate: latest })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = mount(client, null);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    latest = { ...original, id: 'update-new' };
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    await userEvent.type(screen.getByLabelText('Draft message'), 'My draft');
    unavailable = true;
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    expect(screen.getByRole('complementary', { name: 'Event update' })).toBeInTheDocument();
    expect(screen.getByLabelText('Draft message')).toHaveValue('My draft');
    view.unmount();
    client.clear();
  });
});
