# @clicklore/browser

Framework-agnostic browser SDK for Clicklore. It records which features people click and which
they ignore, who they are, and where they struggle: rage and dead clicks, errors after clicks,
failed requests, slow responses and field errors. No runtime dependencies; the script-tag build
stays under 12 KB gzip.

For React and Next.js, Vue or Angular, use `@clicklore/react`, `@clicklore/vue` or
`@clicklore/angular`: they call this SDK and report router templates as page routes.

## Install

```sh
pnpm add @clicklore/browser
```

```ts
import { identify, init } from '@clicklore/browser';

init({ projectKey: 'cl_…', host: 'https://ingest.example.com' });

// after login
identify(user.id, { plan: user.plan });
```

`init()` is a no-op during server rendering. An invalid project key or host configuration logs
an error and leaves capture inactive. Once initialised, later calls are ignored. Calls made
before the first `init()` (for example `identify()` in a component that renders first) are queued
and replayed when capture initialises successfully.

### Script tag

```html
<script src="https://ingest.example.com/sdk/clicklore.js" data-key="cl_…" defer></script>
```

The script initialises itself and exposes the API as `window.clicklore`. Optional attributes:
`data-host` (defaults to the script's origin), `data-mask-all-text`, `data-capture-input-values`,
`data-require-consent` and `data-debug`.

Load the SDK once per page. A second copy (two tags, or a tag plus the npm package) logs a
warning and stays inactive, so nothing is counted twice.

## Configuration

| Option | Default | |
|---|---|---|
| `projectKey` | (required) | Public project key, `cl_…`. |
| `host` | (required) | Ingest host. The script tag defaults to its own origin. |
| `capture` | all on | `{ pages, clicks, impressions, forms, errors, network, slowInteractions, copy }`; set any to `false`. |
| `captureInputValues` | `false` | Record committed field values (change/blur, Enter in search boxes). |
| `maskAllText` | `false` | Never capture element text; labels stay empty. |
| `requireConsent` | `false` | Capture and store nothing until `optIn()`. |
| `respectDoNotTrack` | `false` | Capture nothing when the browser sends Do Not Track or Global Privacy Control. |
| `trackAttribute` | `data-track` | Attribute holding explicit element names. |
| `route` | heuristic | `(pathname) => template \| undefined`, e.g. `/projects/:id`. |
| `sanitizeUrl` | heuristic | `(pathname) => sanitizedPath \| undefined`. Sets the recorded page path and the fallback route. Returning `undefined` uses the built-in redaction. |
| `slowInteractionMs` | `500` | Minimum duration of a slow interaction. |
| `flushIntervalMs` | `5000` | How often batches are sent. |
| `flushAt` | `50` | Queue size that triggers an immediate send. |
| `sessionTimeoutMs` | 30 minutes | Inactivity that starts a new session. |
| `storagePrefix` | `cl` | Prefix of the `localStorage` keys. |
| `debug` | `false` | Log captured events and warn when a batch is dropped after an HTTP 4xx response. |

## Naming elements

Elements are identified, in order, by:

1. `data-track="export-csv"`: an explicit name you choose.
2. `data-cl`: component and source location, added at build time by `@clicklore/annotate`.
3. A fallback from the route, element kind, accessible label and a stable selector (ids, `name`,
   `data-testid`; never hashed class names).

Other attributes, on an element or any ancestor:

- `data-cl-mask`: capture interactions but no text.
- `data-cl-ignore`: capture nothing inside.
- `data-cl-capture`: capture this field's value even without `captureInputValues`.

`data-cl-mask` and `data-cl-ignore` also apply across shadow roots.

## Privacy defaults

- Field values are not captured unless you opt in (`captureInputValues`, or `data-cl-capture`
  per field). Even then, passwords, hidden and file inputs, payment (`cc-*`) and one-time-code
  fields, and fields named or labelled like secrets are never captured.
- Typed text is never used as a label, including in `contenteditable` editors.
- Clickable containers use an accessible label, a `title` or a short text-only caption.
- Page paths redact ID-like segments, JWTs and emails. Use `sanitizeUrl` to cover
  application-specific patterns. The callback receives the pathname alone.
- Labels, titles, error messages and captured values are redacted (emails, long numbers, UUIDs,
  tokens) and truncated. Custom event props are redacted for emails and long numbers. User traits
  are sent as given.
- IP addresses are never stored.
- With `requireConsent`, nothing is sent or written to `localStorage` before `optIn()`.
- `optOut()` stops capture, drops queued and unsent data, and removes the stored ids. The choice
  is remembered.

The SDK stores these `localStorage` keys (with the default prefix): `cl_a` anonymous id, `cl_u`
user id, `cl_g` groups, `cl_s` session, `cl_q_<projectKey>` batches waiting for a retry, and
`cl_c` consent choice. Old shared `cl_q` batches are discarded when capture starts. It sets no
cookies.

## API

| Function | |
|---|---|
| `init(config)` | Start capturing. |
| `identify(userId, traits?)` | Associate this visitor with your user id; traits show on their profile. |
| `group(type, id)` | Associate this visitor with a group, e.g. `group('org', 'acme')`. |
| `reset()` | Forget the user (call on logout): new anonymous id and session. |
| `track(name, props?)` | Record a custom event. Names are trimmed and truncated. Props are strings, numbers, booleans, `null` or dates. |
| `setRoute(template)` | Report the route template of the current URL, e.g. `/projects/[id]`. |
| `optIn()` / `optOut()` | Record the visitor's consent choice. |
| `flush()` | Send queued events now. |
| `shutdown()` | Stop capturing; removes all listeners and patches. |
| `getAnonymousId()` | The anonymous visitor id; `null` before `init()`. |
| `getSessionId()` | The current session id; `null` until capture starts. Never starts a session. |

The same functions are available as one object, `clicklore` (type `ClickloreApi`).
