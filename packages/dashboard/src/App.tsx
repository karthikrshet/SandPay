import { useEffect, useState, type ReactNode } from 'react';
import { api, LiveContext, setCsrf } from './api.ts';
import { Empty, ErrorBox } from './components/ui.tsx';
import { LinksPage, SettlementsPage, SubscriptionsPage } from './pages/Billing.tsx';
import { GatewaysPage } from './pages/Gateways.tsx';
import { Home } from './pages/Home.tsx';
import { OrderDetail, OrdersPage } from './pages/Orders.tsx';
import { PaymentDetail, PaymentsPage } from './pages/Payments.tsx';
import { ScenariosPage } from './pages/Scenarios.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { TimePage } from './pages/Time.tsx';
import { WebhooksPage } from './pages/Webhooks.tsx';
import { Link, match, usePath } from './router.tsx';
import type { Session } from './types.ts';

const NAV = [
  { to: '/', label: 'Home' },
  { to: '/gateways', label: 'Gateways' },
  { to: '/orders', label: 'Orders' },
  { to: '/payments', label: 'Payments' },
  { to: '/links', label: 'Links' },
  { to: '/subscriptions', label: 'Subscriptions' },
  { to: '/settlements', label: 'Settlements' },
  { to: '/webhooks', label: 'Webhooks' },
  { to: '/scenarios', label: 'Scenarios' },
  { to: '/time', label: 'Time' },
  { to: '/settings', label: 'Settings' },
];

/** Re-renders views when the server reports a change, at most every 250 ms. */
function useLiveUpdates(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      timer ??= setTimeout(() => {
        timer = null;
        setVersion((v) => v + 1);
      }, 250);
    };
    const source = new EventSource('/_sandpay/api/stream');
    for (const type of ['event', 'delivery', 'reset']) source.addEventListener(type, bump);
    return () => {
      source.close();
      if (timer) clearTimeout(timer);
    };
  }, []);
  return version;
}

export function route(path: string, session: Session): ReactNode {
  const order = match('/orders/:id', path);
  if (order?.id) return <OrderDetail id={order.id} />;
  const payment = match('/payments/:id', path);
  if (payment?.id) return <PaymentDetail id={payment.id} />;
  switch (path) {
    case '/':
      return <Home session={session} />;
    case '/gateways':
      return <GatewaysPage />;
    case '/orders':
      return <OrdersPage />;
    case '/payments':
      return <PaymentsPage />;
    case '/links':
      return <LinksPage />;
    case '/subscriptions':
      return <SubscriptionsPage />;
    case '/settlements':
      return <SettlementsPage />;
    case '/webhooks':
      return <WebhooksPage />;
    case '/scenarios':
      return <ScenariosPage />;
    case '/time':
      return <TimePage />;
    case '/settings':
      return <SettingsPage />;
    default:
      return <Empty>Page not found.</Empty>;
  }
}

export function App() {
  const path = usePath();
  const live = useLiveUpdates();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Session>('/session').then(
      (s) => {
        setCsrf(s.csrf);
        setSession(s);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [live]);

  return (
    <LiveContext.Provider value={live}>
      <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
        <aside className="bg-sp-navy text-white lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
          <div className="flex items-center justify-between gap-3 px-5 py-4 lg:block">
            <Link to="/" className="inline-flex items-center gap-2.5 text-lg font-bold text-white">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-sp-primary text-sm font-extrabold" aria-hidden="true">
                S
              </span>
              SandPay
            </Link>
            <p className="mt-3 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">TEST MODE · no real money</p>
          </div>
          <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:pb-6">
            {NAV.map((item) => {
              const active = item.to === '/' ? path === '/' : path.startsWith(item.to);
              return (
                <Link key={item.to} to={item.to} ariaCurrent={active} className={`whitespace-nowrap rounded-md px-3 py-2 text-sm ${active ? 'bg-white/12 font-semibold text-white shadow-[inset_3px_0_0_var(--color-sp-accent)]' : 'text-white/75 hover:bg-white/8 hover:text-white'}`}>
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>
        <div className="min-w-0">
          <main className="mx-auto max-w-6xl px-4 py-6 lg:px-8">
            <h1 className="sr-only">{`SandPay · ${NAV.find((n) => (n.to === '/' ? path === '/' : path.startsWith(n.to)))?.label ?? 'Dashboard'}`}</h1>
            {error && <ErrorBox message={error} />}
            {session ? route(path, session) : !error && <Empty>Loading…</Empty>}
          </main>
          <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-sp-muted lg:px-8">SandPay is an independent open-source test tool, not affiliated with or endorsed by Razorpay, PhonePe, Cashfree, PayU or Paytm.</footer>
        </div>
      </div>
    </LiveContext.Provider>
  );
}
