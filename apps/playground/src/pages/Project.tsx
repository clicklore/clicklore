import { useState } from 'react';
import { useParams } from 'react-router';

const TABS = ['Overview', 'Activity', 'Files'] as const;

function blockMainThread(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // simulate an expensive synchronous computation
  }
}

export function ProjectPage() {
  const { id } = useParams();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Overview');
  const [report, setReport] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState(false);

  function exportCsv() {
    // Broken feature: throws, which becomes an error click on this button.
    throw new Error(`CSV export failed for project ${id}: missing column "owner"`);
  }

  function generateReport() {
    // Slow feature: blocks the main thread long enough to be a slow interaction.
    blockMainThread(700);
    setReport(`Report generated for project ${id}`);
  }

  async function archive() {
    // Failing feature: the request 404s, which becomes a failed action.
    const res = await fetch(`/api/projects/${id}/archive`, { method: 'POST' });
    setArchiveError(!res.ok);
  }

  return (
    <section>
      <h1>Project {id}</h1>
      <div role="tablist" className="tabs">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="card">
        <p>
          Showing <strong>{tab}</strong> for project {id}.
        </p>
        <div className="row">
          <button type="button" className="secondary" onClick={exportCsv}>
            Export CSV
          </button>
          <button type="button" className="secondary" onClick={generateReport}>
            Generate report
          </button>
          <button type="button" className="danger" onClick={archive}>
            Archive project
          </button>
        </div>
        {report && <p className="ok">{report}</p>}
        {archiveError && <p className="error">Could not archive the project.</p>}
      </div>
    </section>
  );
}
