import { type FormEvent, useState } from 'react';

export function SettingsPage() {
  const [emailError, setEmailError] = useState(false);
  const [notifications, setNotifications] = useState(true);

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '');
    setEmailError(!email.endsWith('@acme.io'));
  }

  return (
    <section>
      <h1>Settings</h1>
      <form className="card" name="profile" onSubmit={save} noValidate>
        <label>
          Work email
          <input name="email" type="email" aria-invalid={emailError} placeholder="you@acme.io" />
        </label>
        {emailError && <p className="error">Use your @acme.io address.</p>}
        <label>
          Display name
          <input name="displayName" />
        </label>
        <button
          type="button"
          role="switch"
          aria-checked={notifications}
          className="switch"
          onClick={() => setNotifications((n) => !n)}
        >
          Email notifications {notifications ? 'on' : 'off'}
        </button>
        <div className="row">
          <button type="submit" className="primary">
            Save profile
          </button>
          {/* No handler and no visible effect: users click it repeatedly (rage + dead clicks). */}
          <button type="button" className="secondary">
            Save preferences
          </button>
        </div>
      </form>
    </section>
  );
}
