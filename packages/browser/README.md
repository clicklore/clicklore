# @clicklore/browser

Framework-agnostic browser SDK for Clicklore. It records which features people click and which
they ignore, who they are, and where they struggle: rage and dead clicks, errors after clicks,
failed requests, slow responses and field errors. No runtime dependencies; the script-tag build
stays under 12 KB gzip.

For React and Next.js, Vue or Angular, use `@clicklore/react`, `@clicklore/vue` or
`@clicklore/angular`: they call this SDK and report router templates as page routes.

## Install

```sh
npm install @clicklore/browser
```

```ts
import { init } from '@clicklore/browser';

init({
  projectKey: 'cl_…', // Copy the public key from your Clicklore project.
  host: 'https://ingest.example.com', // The URL of your Clicklore deployment.
});
```

`init()` is a no-op during server rendering. An invalid project key or host configuration logs
an error and leaves capture inactive. Once initialised, later calls are ignored. Calls made
before the first `init()` (for example `identify()` in a component that renders first) are queued
and replayed when capture initialises successfully.

### Script tag

```html
<script src="https://ingest.example.com/sdk/clicklore.js" data-key="cl_…" defer></script>
```

Use a classic script tag. It initializes itself and exposes the API as `window.clicklore`. Set
`data-host` if the ingest URL differs from the script origin, including when ingest runs under a
reverse proxy path. Boolean attributes are enabled by their presence. The options are
`data-mask-all-text`, `data-capture-input-values`, `data-require-consent` and `data-debug`.

To use methods before the deferred script loads, put this stub before the SDK tag and before
your application code. The SDK initializes from the tag, then replays the queue in order.

```html
<script>
  {
    const q = [];
    window.clicklore = { q };
    for (const name of ['track', 'identify', 'group', 'reset', 'setRoute', 'optIn', 'optOut']) {
      window.clicklore[name] = (...args) => q.push(sdk => sdk[name](...args));
    }
  }
</script>
<script src="https://ingest.example.com/sdk/clicklore.js" data-key="cl_…" data-require-consent defer></script>
```

For function options such as `sanitizeUrl`, omit `data-key` and call `window.clicklore.init(config)`
after the script has loaded, for example in a `DOMContentLoaded` listener registered before the
deferred tag runs.

Load the SDK once per page. A second copy (two tags, or a tag plus the npm package) logs a
warning and stays inactive, so nothing is counted twice.

### Self-hosting and CSP

Set `host` to the browser-accessible base URL of your deployment. The SDK sends to
`{host}/v1/b`. If your project uses an origin allowlist, include the origin of the app doing
the capturing. Your app's CSP must permit the ingest origin in `connect-src` for fetch and
beacons. Use `'self'` for same-origin ingest. For a script tag, also allow the script origin in
`script-src` or authorize the tag with your CSP's nonce. Give the inline stub a nonce or hash if
your policy restricts inline scripts. Bundled SDK installs follow the policy for your app's
JavaScript.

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

Use these attributes to control capture:

- `data-cl-mask`: suppress element labels and field values on the element and its descendants.
- `data-cl-ignore`: skip element interactions on the element and its descendants.
- `data-cl-capture`: capture this field's value even without `captureInputValues`.

`data-cl-mask` and `data-cl-ignore` also apply across shadow roots.

## Privacy defaults

- Capture includes page views and exits, time and scroll depth, quick backs, interactive element
  impressions and clicks, rage and dead clicks, form interactions and validation, and copy
  events attributed to elements. Clipboard contents are excluded. Capture also includes uncaught
  errors, failures attributed to clicks (error messages or request method, templated path and
  status), and slow interactions when the browser supports Event Timing.
- Sessions carry an anonymous id, an external referrer (host and templated path), UTM values,
  screen size, language and timezone. Calls to `identify()`, `group()` or `track()` add data
  supplied by your app.
- Field values are not captured unless you opt in (`captureInputValues`, or `data-cl-capture`
  per field). Even then, passwords, hidden and file inputs, payment (`cc-*`) and one-time-code
  fields, and fields named or labelled like secrets are never captured.
- Typed text is never used as a label, including in `contenteditable` editors.
- Clickable containers use an accessible label, a `title` or a short text-only caption.
- Page paths redact ID-like segments, JWTs and emails. Use `sanitizeUrl` to cover
  application-specific patterns. The callback receives the pathname alone and controls the
  recorded page path and fallback route. Review explicit route templates, UTM values, titles,
  error messages and developer-supplied properties separately.
- Labels, titles, error messages and captured values are redacted (emails, long numbers, UUIDs,
  tokens) and truncated. Custom event props are redacted for emails and long numbers. User traits
  are sent as given.
- Clicklore stores no IP addresses in analytics rows.
- Set `requireConsent: true` (or `data-require-consent` on the script) and call `optIn()` from
  your consent UI after the visitor accepts. The SDK sends no capture and writes nothing to
  `localStorage` while it waits for consent. Consent is remembered across reloads.
- `optOut()` stops capture, drops queued and unsent data, and removes the stored ids. The choice
  is remembered.

The SDK stores these `localStorage` keys (with the default prefix): `cl_a` anonymous id, `cl_u`
user id, `cl_g` groups, `cl_s` session, `cl_q_<projectKey>` batches waiting for a retry, and
`cl_c` consent choice. Old shared `cl_q` batches are discarded when capture starts. It sets no
cookies.

```ts
import { init, optIn, optOut } from '@clicklore/browser';

init({
  projectKey: 'cl_…',
  host: 'https://ingest.example.com',
  requireConsent: true,
  sanitizeUrl: (path) => (path.startsWith('/invite/') ? '/invite/:code' : undefined),
});

document.querySelector('#analytics-accept')?.addEventListener('click', optIn);
document.querySelector('#analytics-decline')?.addEventListener('click', optOut);
```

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
