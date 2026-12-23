import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { CustomerChatPage } from '../pages/CustomerChatPage';
import { LoginPage } from '../pages/LoginPage';
import { HqManagersPage } from '../pages/hq/HqManagersPage';

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('Frontend UI flows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders login validation errors on invalid submit', async () => {
    renderWithProviders(<LoginPage />, ['/login']);
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
      expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    });
  });

  it('renders closed store banner with next opening time and allows customer chat onboarding', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/public/stores/decathlon-hyderabad')) {
        return new Response(
          JSON.stringify({
            store: {
              id: 'store-1',
              name: 'Decathlon Hyderabad',
              slug: 'decathlon-hyderabad',
              address: 'Madhapur',
              city: 'Hyderabad',
              timezone: 'Asia/Kolkata',
              openStatus: {
                isOpen: false,
                timezone: 'Asia/Kolkata',
                currentLocalDate: '2026-12-15',
                currentLocalTime: '22:30',
                nextOpeningAt: '2026-12-16 10:00 (Asia/Kolkata)',
                nextOpeningLabel: 'Tomorrow at 10:00 AM'
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/public/chat/decathlon-hyderabad/start')) {
        return new Response(
          JSON.stringify({
            store: {
              id: 'store-1',
              name: 'Decathlon Hyderabad',
              slug: 'decathlon-hyderabad',
              address: 'Madhapur',
              city: 'Hyderabad',
              timezone: 'Asia/Kolkata',
              openStatus: {
                isOpen: false,
                timezone: 'Asia/Kolkata',
                currentLocalDate: '2026-12-15',
                currentLocalTime: '22:30',
                nextOpeningAt: '2026-12-16 10:00 (Asia/Kolkata)',
                nextOpeningLabel: 'Tomorrow at 10:00 AM'
              }
            },
            customer: { id: 'cust-1', name: 'Aarav', email: 'aarav@example.com' },
            conversation: { id: 'conv-1', status: 'OPEN', createdAt: new Date().toISOString() },
            messages: []
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    renderWithProviders(
      <Routes>
        <Route path="/chat/:slug" element={<CustomerChatPage />} />
      </Routes>,
      ['/chat/decathlon-hyderabad']
    );

    await waitFor(() => {
      expect(screen.getByText('Decathlon Hyderabad')).toBeInTheDocument();
      expect(screen.getAllByText(/Tomorrow at 10:00 AM/i).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.change(screen.getByPlaceholderText(/Aarav Sharma/i), {
      target: { value: 'Aarav' }
    });
    fireEvent.change(screen.getByPlaceholderText(/aarav@example.com/i), {
      target: { value: 'aarav@example.com' }
    });
    fireEvent.click(screen.getByRole('button', { name: /start support chat/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Type your question/i)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('shows clear guidance when no retail stores exist and allows retry on store fetch failure', async () => {
    let failStores = true;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/users')) {
        return new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('/api/stores')) {
        if (failStores) {
          return new Response(
            JSON.stringify({ error: { message: 'Temporary store service error' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ stores: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    renderWithProviders(<HqManagersPage />, ['/hq/managers']);

    fireEvent.click(screen.getByRole('button', { name: /add manager/i }));

    await waitFor(() => {
      expect(screen.getByText(/failed to load stores: temporary store service error/i)).toBeInTheDocument();
    });

    failStores = false;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText(/no retail stores available yet/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /create a retail store/i })).toHaveAttribute('href', '/hq/stores');
    });
    expect(screen.getByLabelText(/assigned store/i)).toBeDisabled();
    expect(fetchMock).toHaveBeenCalled();
  });

  it('populates Assigned Store dropdown with retail stores (active first, system stores excluded)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/users')) {
        return new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('/api/stores')) {
        return new Response(
          JSON.stringify({
            stores: [
              {
                id: '00000000-0000-0000-0000-000000000001',
                name: 'SportAssist Head Office',
                slug: 'head-office',
                address: null,
                city: 'Bengaluru',
                timezone: 'Asia/Kolkata',
                openingHours: {},
                isSystemRecord: true,
                isActive: true,
                chatUrl: null,
                chatPath: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              },
              {
                id: '00000000-0000-0000-0000-000000000002',
                name: 'Decathlon Old Store',
                slug: 'decathlon-old',
                address: null,
                city: 'Pune',
                timezone: 'Asia/Kolkata',
                openingHours: {},
                isSystemRecord: false,
                isActive: false,
                chatUrl: null,
                chatPath: '/chat/decathlon-old',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              },
              {
                id: '00000000-0000-0000-0000-000000000003',
                name: 'Decathlon Hyderabad',
                slug: 'decathlon-hyderabad',
                address: null,
                city: 'Hyderabad',
                timezone: 'Asia/Kolkata',
                openingHours: {},
                isSystemRecord: false,
                isActive: true,
                chatUrl: null,
                chatPath: '/chat/decathlon-hyderabad',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    renderWithProviders(<HqManagersPage />, ['/hq/managers']);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/stores'), expect.anything());
    });

    fireEvent.click(screen.getByRole('button', { name: /add manager/i }));

    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Decathlon Hyderabad/i })).toBeInTheDocument();
    });

    const select = screen.getByLabelText(/assigned store/i) as HTMLSelectElement;
    expect(select).toBeEnabled();
    const optionTexts = Array.from(select.options).map((o) => o.textContent);

    expect(optionTexts).toEqual([
      'Select store...',
      'Decathlon Hyderabad (decathlon-hyderabad)',
      'Decathlon Old Store (decathlon-old) (Inactive)'
    ]);

    fireEvent.change(select, { target: { value: '00000000-0000-0000-0000-000000000003' } });
    expect(select.value).toBe('00000000-0000-0000-0000-000000000003');
  });
});
