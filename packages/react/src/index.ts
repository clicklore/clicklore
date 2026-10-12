// The whole SDK API, so apps import from one package and share one SDK instance. Named on purpose:
// Next.js rejects `export *` in 'use client' modules, which every built file of this package is.
export {
  type CaptureOptions,
  type ClickloreApi,
  type ClickloreConfig,
  clicklore,
  flush,
  getAnonymousId,
  getSessionId,
  group,
  identify,
  init,
  optIn,
  optOut,
  reset,
  SDK_VERSION,
  setRoute,
  shutdown,
  track,
} from '@clicklore/browser';
export {
  ClickloreProvider,
  type ClickloreProviderProps,
  type ClickloreUser,
  useClicklore,
} from './provider';
export { type RouteParams, templateFromParams } from './route';
