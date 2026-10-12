import { useState } from 'react';

export function BillingPage() {
  const [failed, setFailed] = useState(false);

  async function upgrade() {
    const res = await fetch('/api/billing/upgrade', { method: 'POST' });
    setFailed(!res.ok);
  }

  return (
    <section>
      <h1>Billing</h1>
      <div className="plans">
        <div className="card">
          <h2>Free</h2>
          <p>3 projects, 1 member</p>
          <button type="button" className="secondary" disabled>
            Current plan
          </button>
        </div>
        <div className="card highlight">
          <h2>Pro</h2>
          <p>Unlimited projects, 10 members</p>
          <button type="button" className="primary" onClick={upgrade}>
            Upgrade to Pro
          </button>
          {failed && <p className="error">Payment provider unavailable. Try again later.</p>}
        </div>
      </div>
    </section>
  );
}
