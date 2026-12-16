import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Clock,
  MapPin,
  MessageSquare,
  RotateCcw,
  Send,
  Store as StoreIcon
} from 'lucide-react';
import { useParams } from 'react-router-dom';
import { z } from 'zod';
import { ErrorState, LoadingSkeleton } from '../components/StateViews';
import { apiRequest } from '../lib/api';
import { StoreOpenStatus } from '../types';

interface ChatMessage {
  id: string;
  senderType: 'CUSTOMER' | 'AI' | 'MANAGER';
  content: string;
  createdAt: string;
}

interface PublicStoreInfo {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  city: string | null;
  timezone: string;
  openStatus: StoreOpenStatus;
}

interface StoredChatSession {
  customerId: string;
  conversationId: string;
  customerName: string;
  customerEmail: string;
}

const startSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name'),
  email: z.string().trim().email('Please enter a valid email address')
});

type StartForm = z.infer<typeof startSchema>;

export function CustomerChatPage() {
  const { slug = '' } = useParams();
  const storageKey = `sportassist_chat_${slug}`;

  const [store, setStore] = useState<PublicStoreInfo | null>(null);
  const [loadingStore, setLoadingStore] = useState(true);
  const [storeError, setStoreError] = useState<string | null>(null);

  const [session, setSession] = useState<StoredChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<StartForm>({
    resolver: zodResolver(startSchema)
  });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingStore(true);
      setStoreError(null);
      try {
        const res = await apiRequest<{ store: PublicStoreInfo }>(`/api/public/stores/${slug}`, {
          skipAuth: true
        });
        if (!active) return;
        setStore(res.store);

        const raw = localStorage.getItem(storageKey);
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as StoredChatSession;
            const hist = await apiRequest<{
              messages: ChatMessage[];
              store: { openStatus: StoreOpenStatus };
            }>(
              `/api/public/chat/${slug}/conversations/${parsed.conversationId}/messages?customerId=${encodeURIComponent(
                parsed.customerId
              )}`,
              { skipAuth: true }
            );
            if (!active) return;
            setSession(parsed);
            setMessages(hist.messages);
          } catch {
            localStorage.removeItem(storageKey);
          }
        }
      } catch (err) {
        if (active) {
          setStoreError(err instanceof Error ? err.message : 'Unable to load store chat');
        }
      } finally {
        if (active) setLoadingStore(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [slug, storageKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const onStartChat = async (values: StartForm) => {
    setSendError(null);
    const res = await apiRequest<{
      store: PublicStoreInfo;
      customer: { id: string; name: string; email: string };
      conversation: { id: string };
      messages: ChatMessage[];
    }>(`/api/public/chat/${slug}/start`, {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify(values)
    });

    const newSession: StoredChatSession = {
      customerId: res.customer.id,
      conversationId: res.conversation.id,
      customerName: res.customer.name,
      customerEmail: res.customer.email
    };
    localStorage.setItem(storageKey, JSON.stringify(newSession));
    setStore(res.store);
    setSession(newSession);
    setMessages(res.messages);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !inputText.trim() || isSending) return;

    const text = inputText.trim();
    setInputText('');
    setSendError(null);
    setIsSending(true);

    const optimisticId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        senderType: 'CUSTOMER',
        content: text,
        createdAt: new Date().toISOString()
      }
    ]);

    try {
      const res = await apiRequest<{
        customerMessage: ChatMessage;
        aiMessage: ChatMessage;
        storeStatus: StoreOpenStatus;
      }>(`/api/public/chat/${slug}/message`, {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          conversationId: session.conversationId,
          customerId: session.customerId,
          message: text
        })
      });

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        res.customerMessage,
        res.aiMessage
      ]);
      setStore((prev) => (prev ? { ...prev, openStatus: res.storeStatus } : prev));
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInputText(text);
      setSendError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setIsSending(false);
    }
  };

  const handleResetSession = () => {
    localStorage.removeItem(storageKey);
    setSession(null);
    setMessages([]);
    setSendError(null);
  };

  if (loadingStore) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (storeError || !store) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <ErrorState message={storeError || 'Store chat link not found'} />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Store Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <StoreIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900">{store.name}</h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {store.city || store.address ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {[store.address, store.city].filter(Boolean).join(', ')}
                  </span>
                ) : null}
                <span>· English & हिन्दी supported</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {store.openStatus.isOpen ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Open Now
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-600/20">
                <Clock className="h-3.5 w-3.5" />
                Closed · Opens {store.openStatus.nextOpeningLabel ?? 'later'}
              </span>
            )}
            {session ? (
              <button
                type="button"
                onClick={handleResetSession}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                title="Start a new conversation"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                New Chat
              </button>
            ) : null}
          </div>
        </div>

        {!store.openStatus.isOpen ? (
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
            This store is currently closed ({store.openStatus.currentLocalTime}{' '}
            {store.openStatus.timezone}).{' '}
            {store.openStatus.nextOpeningLabel
              ? `Next opening time: ${store.openStatus.nextOpeningLabel}. `
              : ''}
            You can still ask questions and our team will follow up by email if needed.
          </div>
        ) : null}
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6">
        {!session ? (
          <div className="my-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-center gap-2.5 text-blue-600">
              <MessageSquare className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                Customer Support
              </span>
            </div>
            <h2 className="mt-2 text-lg font-semibold text-slate-900">
              Chat with {store.name}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Enter your name and email so our store team can reply if your question needs manager
              review. You can ask in English or Hindi.
            </p>

            <form onSubmit={handleSubmit(onStartChat)} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">Your Name</label>
                <input
                  {...register('name')}
                  placeholder="e.g., Aarav Sharma"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
                {errors.name ? (
                  <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>
                ) : null}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Email Address</label>
                <input
                  type="email"
                  {...register('email')}
                  placeholder="aarav@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
                {errors.email ? (
                  <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
                ) : null}
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {isSubmitting ? 'Starting conversation...' : 'Start Support Chat'}
              </button>
            </form>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
              Chatting as <span className="font-medium text-slate-900">{session.customerName}</span>{' '}
              ({session.customerEmail})
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {messages.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  Hello {session.customerName}! Ask any question about {store.name} products,
                  prices, store policies, or services in English or हिन्दी.
                </div>
              ) : null}

              {messages.map((msg) => {
                const isCustomer = msg.senderType === 'CUSTOMER';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                        isCustomer
                          ? 'bg-blue-600 text-white'
                          : msg.senderType === 'MANAGER'
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-950'
                            : 'border border-slate-200 bg-slate-100 text-slate-900'
                      }`}
                    >
                      {msg.senderType === 'MANAGER' ? (
                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                          Store Manager Reply
                        </span>
                      ) : null}
                      {msg.content}
                    </div>
                    <span className="mt-1 px-1 text-[11px] text-slate-400">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                );
              })}

              {isSending ? (
                <div className="flex items-start">
                  <div className="rounded-2xl border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:0.15s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:0.3s]" />
                      <span className="ml-1.5 text-xs">Searching store knowledge...</span>
                    </span>
                  </div>
                </div>
              ) : null}

              <div ref={bottomRef} />
            </div>

            {sendError ? (
              <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
                {sendError}
              </div>
            ) : null}

            <form
              onSubmit={handleSendMessage}
              className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Type your question in English or हिन्दी..."
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                disabled={isSending}
              />
              <button
                type="submit"
                disabled={isSending || !inputText.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
