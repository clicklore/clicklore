import { useClicklore } from '@clicklore/react';
import { ClickloreRoutes } from '@clicklore/react/react-router';
import { useState } from 'react';
import { NavLink, Route } from 'react-router';
import { BillingPage } from './pages/Billing';
import { HomePage } from './pages/Home';
import { ProjectPage } from './pages/Project';
import { ProjectsPage } from './pages/Projects';
import { SettingsPage } from './pages/Settings';

/**
 * A small "product" with deliberately good and bad UI, used to exercise every capture signal:
 * see each page for the friction it contains.
 */
export function App() {
  const { identify, reset } = useClicklore();
  const [user, setUser] = useState<string | null>(null);

  function signIn() {
    identify('user_jane', { email: 'jane@acme.io', plan: 'pro', name: 'Jane Cooper' });
    setUser('Jane Cooper');
  }

  function signOut() {
    reset();
    setUser(null);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">Acme Projects</span>
        <nav>
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/projects">Projects</NavLink>
          <NavLink to="/settings">Settings</NavLink>
          <NavLink to="/billing">Billing</NavLink>
        </nav>
        {user ? (
          <button type="button" className="ghost" onClick={signOut}>
            Sign out {user}
          </button>
        ) : (
          <button type="button" className="ghost" onClick={signIn}>
            Sign in as Jane
          </button>
        )}
      </header>
      <main>
        {/* Reports route patterns such as /projects/:id instead of guessed ones. */}
        <ClickloreRoutes>
          <Route path="/" element={<HomePage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/billing" element={<BillingPage />} />
        </ClickloreRoutes>
      </main>
      <footer>
        {/* Rendered on every page and never clicked: shows up as an unused feature. */}
        <button type="button" className="link" onClick={() => alert('Invites are coming soon')}>
          Invite teammates
        </button>
      </footer>
    </div>
  );
}
