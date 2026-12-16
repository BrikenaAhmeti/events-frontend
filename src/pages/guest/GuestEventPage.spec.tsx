import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { GuestEventPage } from './GuestEventPage';
import { PublicEventPage } from './PublicEventPage';

describe('GuestEventPage', () => {
  beforeEach(() => {
    server.use(http.get('http://localhost:3000/api/v1/guest/events/event-a/updates', () => HttpResponse.json({ latestUpdate: null })));
  });

  it('refreshes event details without clearing the chat, moving focus, or dropping a draft', async () => {
    let venue = 'Old hall';
    let revision = 'before-open';
    let offline = false;
    let releaseAnswer: (() => void) | undefined;
    const pendingAnswer = new Promise<void>((resolve) => { releaseAnswer = resolve; });
    const historyRequests = vi.fn(() => HttpResponse.json({ id: 'chat-a', language: 'en',
      messages: [{ id: 'welcome', role: 'CONCIERGE', content: 'Welcome to your event.' }] }));
    const latestUpdate = () => ({ id: revision, eventName: 'Leadership Forum', createdAt: new Date().toISOString(), fields: ['Venue'] });
    server.use(
      http.get('http://localhost:3000/api/v1/guest/events/event-a', () => offline ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({
        id: 'event-a', name: 'Leadership Forum', category: 'CONFERENCE', venue,
        startAt: '2027-10-12T08:00:00Z', endAt: '2027-10-14T18:00:00Z', timezone: 'Europe/Lisbon', schedule: [], latestUpdate: latestUpdate(),
      })),
      http.get('http://localhost:3000/api/v1/guest/events/event-a/updates', () => HttpResponse.json({ latestUpdate: latestUpdate() })),
      http.get('http://localhost:3000/api/v1/guest/events/event-a/concierge/messages', historyRequests),
      http.post('http://localhost:3000/api/v1/guest/events/event-a/concierge/stream', async () => {
        await pendingAnswer;
        return new HttpResponse(JSON.stringify({ type: 'message', message: { id: 'reply-a', role: 'CONCIERGE', content: 'I can help with your visit.' } }) + '\n',
          { headers: { 'Content-Type': 'application/x-ndjson' } });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/guest/events/event-a']}><Routes><Route path="/guest/events/:eventId" element={<GuestEventPage />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Welcome to your event.')).toBeInTheDocument();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const draft = screen.getByLabelText('Write a message…');
    await userEvent.type(draft, 'Where should I go?');
    venue = 'Grand Pavilion';
    revision = 'new-update';
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    expect(await screen.findByText('Grand Pavilion')).toBeInTheDocument();
    expect(screen.getByText('The event creator has updated Leadership Forum.')).toBeInTheDocument();
    expect(draft).toHaveValue('Where should I go?');
    expect(draft).toHaveFocus();
    expect(screen.getByText('Welcome to your event.')).toBeInTheDocument();
    expect(historyRequests).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(screen.getByRole('status', { name: 'Preparing a response' })).toBeInTheDocument();
    venue = 'Terrace';
    revision = 'next-update';
    await act(() => client.refetchQueries({ queryKey: ['guest-event-updates', 'event-a'] }));
    expect(await screen.findByText('Terrace')).toBeInTheDocument();
    expect(screen.getByText('Where should I go?')).toBeInTheDocument();
    expect(historyRequests).toHaveBeenCalledOnce();
    releaseAnswer?.();
    expect(await screen.findByText('I can help with your visit.')).toBeInTheDocument();
    await userEvent.type(draft, 'My next question');
    offline = true;
    await act(() => client.refetchQueries({ queryKey: ['guest-event', 'event-a'] }));
    expect(screen.getByLabelText('Write a message…')).toBe(draft);
    expect(draft).toHaveValue('My next question');
    view.unmount();
    client.clear();
  });
  it('shows the guest chat before the event begins when access is confirmed', async () => {
    server.use(
      http.get('http://localhost:3000/api/v1/guest/events/event-a', () => HttpResponse.json({
        id: 'event-a', name: 'Leadership Forum', category: 'CONFERENCE', description: 'A leadership forum',
        destination: 'Lisbon', venue: 'Riverside Hall', venueAddress: null, venueDetails: null,
        restroomInformation: null, accessibilityInformation: null, parkingInformation: null,
        wifiInformation: null, organizerName: 'Morgan Reed',
        startAt: new Date(Date.now() + 3_600_000).toISOString(),
        endAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
        accessClosesAt: new Date(Date.now() + 7 * 3_600_000).toISOString(),
        timezone: 'Europe/Lisbon', schedule: [],
      })),
      http.get('http://localhost:3000/api/v1/guest/events/event-a/concierge/messages', () => HttpResponse.json({ id: null, language: null, messages: [] })),
    );
    renderApp(<MemoryRouter initialEntries={['/guest/events/event-a']}><Routes><Route path="/guest/events/:eventId" element={<GuestEventPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Leadership Forum' })).toBeInTheDocument();
    expect(await screen.findByText('Which language would you like to use for this chat?')).toBeInTheDocument();
  });

  it('resumes a verified guest session from the shared event link without asking twice', async () => {
    server.use(
      http.get('http://localhost:3000/api/v1/public/events/forum', () => HttpResponse.json({
        id: 'event-a', slug: 'forum', accessState: 'ACTIVE', hasActiveSession: true,
      })),
    );
    renderApp(<MemoryRouter initialEntries={['/e/forum']}><Routes>
      <Route path="/e/:slug" element={<PublicEventPage />} />
      <Route path="/guest/events/event-a" element={<p>Verified guest chat</p>} />
    </Routes></MemoryRouter>);
    expect(await screen.findByText('Verified guest chat')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your full name and email')).not.toBeInTheDocument();
  });

  it('asks a guest opening a shared chat URL in a fresh browser to confirm their details', async () => {
    let accessBody: unknown;
    let identified = false;
    server.use(
      http.get('http://localhost:3000/api/v1/guest/events/event-a', () => identified
        ? HttpResponse.json({
          id: 'event-a', name: 'Leadership Forum', category: 'CONFERENCE', description: null,
          destination: 'Lisbon', venue: 'Riverside Hall', venueAddress: null, venueDetails: null,
          restroomInformation: null, accessibilityInformation: null, parkingInformation: null,
          wifiInformation: null, organizerName: 'Morgan Reed', startAt: '2027-10-12T08:00:00Z',
          endAt: '2027-10-14T18:00:00Z', timezone: 'Europe/Lisbon', schedule: [],
        })
        : HttpResponse.json({
          statusCode: 401, code: 'GUEST_SESSION_REQUIRED', message: 'Guest access is required.',
        }, { status: 401 })),
      http.get('http://localhost:3000/api/v1/public/event-links/event-a', () => HttpResponse.json({ slug: 'leadership-forum' })),
      http.get('http://localhost:3000/api/v1/public/events/leadership-forum', () => HttpResponse.json({
        id: 'event-a', slug: 'leadership-forum', name: 'Leadership Forum', category: 'CONFERENCE',
        description: 'A leadership event', destination: 'Lisbon', venue: 'Riverside Hall',
        startAt: '2027-10-12T08:00:00Z', endAt: '2027-10-14T18:00:00Z', timezone: 'Europe/Lisbon',
        accessState: 'ACTIVE',
      })),
      http.post('http://localhost:3000/api/v1/public/events/leadership-forum/access', async ({ request }) => {
        accessBody = await request.json();
        identified = true;
        return HttpResponse.json({ eventId: 'event-a' });
      }),
      http.get('http://localhost:3000/api/v1/guest/events/event-a/concierge/messages', () => HttpResponse.json({ id: null, language: null, messages: [] })),
    );
    renderApp(<MemoryRouter initialEntries={['/guest/events/event-a']}><Routes>
      <Route path="/guest/events/:eventId" element={<GuestEventPage />} />
      <Route path="/e/:slug" element={<PublicEventPage />} />
    </Routes></MemoryRouter>);

    await userEvent.type(await screen.findByLabelText('Your full name and email'), 'Avery Stone, avery@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Open Feliam' }));
    expect(await screen.findByText('Which language would you like to use for this chat?')).toBeInTheDocument();
    expect(accessBody).toEqual({ fullName: 'Avery Stone', email: 'avery@example.test' });
  });
});
