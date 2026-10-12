import { useClicklore } from '@clicklore/react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';

const PROJECTS = [
  { id: '1042', name: 'Website relaunch', owner: 'Jane' },
  { id: '1043', name: 'Mobile onboarding', owner: 'Omar' },
  { id: '1044', name: 'Q4 pricing test', owner: 'Lea' },
];

export function ProjectsPage() {
  const { track } = useClicklore();
  const [query, setQuery] = useState('');
  const visible = PROJECTS.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    track('project_created', { nameLength: String(name ?? '').length });
    e.currentTarget.reset();
  }

  return (
    <section>
      <h1>Projects</h1>
      <input
        aria-label="Search projects"
        placeholder="Search projects"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="list">
        {visible.map((p) => (
          <li key={p.id}>
            <span>
              <strong>{p.name}</strong> · {p.owner}
            </span>
            {/* One annotated element for every row: the label varies, the identity does not. */}
            <Link className="button secondary" to={`/projects/${p.id}`}>
              Open {p.name}
            </Link>
          </li>
        ))}
      </ul>
      <form className="card" name="new-project" onSubmit={create}>
        <h2>New project</h2>
        <label>
          Name
          <input name="name" required minLength={3} />
        </label>
        <button type="submit" className="primary">
          Create project
        </button>
      </form>
    </section>
  );
}
