import { useNavigate } from 'react-router';

export function HomePage() {
  const navigate = useNavigate();
  return (
    <section className="hero">
      <h1>Ship projects your team actually finishes</h1>
      <p>Plan, track and report on every project in one place.</p>
      <div className="row">
        <button type="button" className="primary" onClick={() => navigate('/projects')}>
          Browse projects
        </button>
        {/* Looks like a button, does nothing: a dead click. */}
        <span className="button secondary" style={{ cursor: 'pointer' }}>
          Watch demo
        </span>
      </div>
    </section>
  );
}
