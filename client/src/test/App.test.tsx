import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { CustomerChatPage } from '../pages/CustomerChatPage';
import { LoginPage } from '../pages/LoginPage';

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
});
