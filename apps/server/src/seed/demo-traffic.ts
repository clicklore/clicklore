import {
  type Batch,
  type ElementDef,
  elementId,
  PROTOCOL_VERSION,
  type Scalar,
  type WireEvent,
} from '@clicklore/protocol';
import {
  CARD_FORM,
  COMPANIES,
  COUNTRIES,
  type DemoElement,
  DWELL,
  ELEMENTS,
  FIRST_NAMES,
  LAST_NAMES,
  REFERRERS,
  ROUTE_TITLES,
  type Route,
  TIMEZONES,
  TRANSITIONS,
  USER_AGENTS,
} from './demo-catalog';

/**
 * Deterministic synthetic traffic for the demo project: people with habits, sessions that walk
 * the route graph, impressions, clicks and the friction hotspots defined in the catalog.
 * Output is wire batches, so seeding exercises the same normaliser and writer as real traffic.
 */

export interface SimulatedBatch {
  batch: Batch;
  /** simulated server receive time (ms epoch) */
  receivedAt: number;
  browser: string;
  os: string;
  device: string;
  country: string;
}

export interface TrafficOptions {
  days: number;
  people: number;
  /** last simulated day ends at this time */
  now: number;
  seed?: number;
}

const DAY_MS = 86_400_000;
const MAX_PAGES = 12;
const SDK = 'web/0.1.0';

interface Person {
  anonId: string;
  userId?: string;
  traits?: Record<string, Scalar>;
  /** chance to be active on a given weekday */
  activity: number;
  agent: (typeof USER_AGENTS)[number];
  country: string;
  identifiedOnce: boolean;
}

export function generateTraffic(options: TrafficOptions): SimulatedBatch[] {
  const rnd = mulberry32(options.seed ?? 42);
  const people = makePeople(options.people, rnd);
  const defs = new Map<string, ElementDef & { el: DemoElement }>();
  for (const el of [...ELEMENTS, CARD_FORM]) defs.set(el.key, { ...toDef(el), el });

  const out: SimulatedBatch[] = [];
  const firstDay = startOfDay(options.now) - (options.days - 1) * DAY_MS;
  for (let d = 0; d < options.days; d++) {
    const dayStart = firstDay + d * DAY_MS;
    const weekday = new Date(dayStart).getUTCDay();
    // gentle growth over the period and quieter weekends
    const factor =
      (0.75 + 0.5 * (d / Math.max(1, options.days - 1))) *
      (weekday === 0 || weekday === 6 ? 0.45 : 1);
    for (const person of people) {
      if (rnd() > person.activity * factor) continue;
      const sessions = rnd() < 0.25 ? 2 : 1;
      for (let s = 0; s < sessions; s++) {
        const start = dayStart + hourOfDay(rnd) * 3_600_000 + Math.floor(rnd() * 3_600_000);
        if (start > options.now - 60_000) continue;
        out.push(simulateSession(person, start, defs, rnd));
      }
    }
  }
  return out;
}

function simulateSession(
  person: Person,
  start: number,
  defs: Map<string, ElementDef & { el: DemoElement }>,
  rnd: () => number,
): SimulatedBatch {
  const events: WireEvent[] = [];
  const used = new Set<string>();
  const sessionId = uuidV7(start, rnd);
  let t = start;
  const [sw, sh] = person.agent.screen;
  const referrer = rnd() < 0.45 ? pick(REFERRERS, rnd) : undefined;
  events.push({
    t: 'ss',
    ts: t,
    p: '/',
    sw,
    sh,
    lang: person.country === 'PL' ? 'pl-PL' : 'en-US',
    tz: TIMEZONES[person.country] ?? 'UTC',
    ...(referrer && { r: referrer }),
    ...(rnd() < 0.12 && { utm: { source: 'newsletter', campaign: 'october-update' } }),
  });

  let identify = false;
  if (person.userId && !person.identifiedOnce) {
    person.identifiedOnce = true;
    identify = true;
    events.push({ t: 'id', ts: t, p: '/' });
  }

  let route: Route = '/';
  let previous: Route | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const projectId = 1000 + Math.floor(rnd() * 40);
    const path = route === '/projects/:id' ? `/projects/${projectId}` : route;
    events.push({ t: 'pv', ts: t, p: route, pa: path, ti: ROUTE_TITLES[route] });

    const [minDwell, maxDwell] = DWELL[route];
    const dwell = minDwell + Math.floor(rnd() ** 2 * (maxDwell - minDwell));
    const pageEnd = t + dwell;

    // quick backs: people bouncing off billing
    if (route === '/billing' && previous && rnd() < 0.18) {
      const d = 1200 + Math.floor(rnd() * 3000);
      events.push({ t: 'qb', ts: t + d, p: route, d });
      events.push({ t: 'pl', ts: t + d, p: route, d, sd: 10 + Math.floor(rnd() * 20) });
      t += d + 400;
      [route, previous] = [previous, route];
      continue;
    }

    const visible = ELEMENTS.filter(
      (el) => (el.route === null || el.route === route) && rnd() < el.visible,
    );
    if (visible.length > 0) {
      events.push({
        t: 'im',
        ts: t + 300,
        p: route,
        els: visible.map((el) => defs.get(el.key)!.id),
      });
      for (const el of visible) used.add(el.key);
    }

    let next: Route | null = null;
    let cursor = t + 800;
    let cardError = false;
    let typedFields = 0;
    let lastField: string | undefined;
    for (const el of visible) {
      if (rnd() >= el.click) continue;
      const def = defs.get(el.key)!;
      cursor += 400 + Math.floor(rnd() * Math.max(1000, dwell / Math.max(1, visible.length)));
      const at = Math.min(cursor, pageEnd - 200);
      const variant = el.variants ? pick(el.variants, rnd) : undefined;
      events.push({
        t: 'ck',
        ts: at,
        p: route,
        el: def.id,
        ...(variant && variant !== def.l && { lb: variant }),
      });
      used.add(el.key);

      let failed = false;
      for (const f of el.friction ?? []) {
        if (rnd() >= f.rate) continue;
        failed = true;
        switch (f.type) {
          case 'rage': {
            const n = 3 + Math.floor(rnd() * 5);
            for (let i = 1; i < n; i++)
              events.push({ t: 'ck', ts: at + i * 140, p: route, el: def.id });
            events.push({ t: 'rc', ts: at + n * 140, p: route, el: def.id, n });
            break;
          }
          case 'dead':
            events.push({ t: 'dc', ts: at + 1000, p: route, el: def.id });
            break;
          case 'failed':
            events.push({
              t: 'fa',
              ts: at + 600,
              p: route,
              el: def.id,
              st: f.status,
              m: f.request,
            });
            break;
          case 'slow':
            events.push({
              t: 'si',
              ts: at + 50,
              p: route,
              el: def.id,
              d: f.minMs + Math.floor(rnd() * (f.maxMs - f.minMs)),
            });
            failed = false; // slow but successful
            break;
          case 'error':
            events.push({ t: 'er', ts: at + 120, p: route, m: f.message, src: f.source });
            events.push({ t: 'ec', ts: at + 120, p: route, el: def.id, m: f.message });
            break;
          case 'fieldError':
            events.push({ t: 'fe', ts: at + 2500, p: route, el: def.id });
            cardError = true;
            break;
        }
      }
      if (el.field) {
        events.push({ t: 'fi', ts: at + 200, p: route, el: def.id });
        typedFields++;
        lastField = def.id;
      }
      if (el.copies) events.push({ t: 'cp', ts: at + 100, p: route, el: def.id });
      if (!failed && el.custom)
        events.push({ t: 'cu', ts: at + 300, p: route, n: el.custom, pr: { route } });
      if (!failed && el.navigates && !next) next = el.navigates;
    }

    if (route === '/billing' && typedFields > 0) {
      const form = defs.get(CARD_FORM.key)!;
      used.add(CARD_FORM.key);
      if (cardError && rnd() < 0.7) {
        events.push({
          t: 'fb',
          ts: pageEnd,
          p: route,
          el: form.id,
          n: typedFields,
          ...(lastField && { lf: lastField }),
        });
      } else {
        events.push({ t: 'fs', ts: Math.max(cursor, t + 2000), p: route, el: form.id });
      }
    }

    const scroll = Math.min(100, 20 + Math.floor(rnd() * 90));
    events.push({ t: 'pl', ts: pageEnd, p: route, d: dwell, sd: scroll });
    t = pageEnd + 300;

    next ??= transition(route, rnd);
    if (!next) break;
    previous = route;
    route = next;
  }

  const batch: Batch = {
    v: PROTOCOL_VERSION,
    sdk: SDK,
    at: t,
    a: person.anonId,
    s: sessionId,
    ...(person.userId && { u: person.userId }),
    ...(identify && person.traits && { ut: person.traits }),
    ...(person.traits?.company !== undefined && { g: { org: String(person.traits.company) } }),
    el: [...used].map((key) => {
      const { el: _el, ...def } = defs.get(key)!;
      return def;
    }),
    e: events,
  };
  return {
    batch,
    receivedAt: t,
    browser: person.agent.browser,
    os: person.agent.os,
    device: person.agent.device,
    country: person.country,
  };
}

function transition(route: Route, rnd: () => number): Route | null {
  let r = rnd();
  for (const [next, p] of TRANSITIONS[route]) {
    if (r < p) return next;
    r -= p;
  }
  return null;
}

function makePeople(count: number, rnd: () => number): Person[] {
  const people: Person[] = [];
  for (let i = 0; i < count; i++) {
    const identified = rnd() < 0.62;
    const tier = rnd();
    const activity = tier < 0.15 ? 0.7 : tier < 0.55 ? 0.25 : 0.07;
    const first = pick(FIRST_NAMES, rnd);
    const last = pick(LAST_NAMES, rnd);
    const company = pick(COMPANIES, rnd);
    const plan = tier < 0.15 ? 'team' : rnd() < 0.35 ? 'pro' : 'free';
    people.push({
      anonId: uuidV4(rnd),
      ...(identified && {
        userId: `user_${(1000 + i).toString()}`,
        traits: {
          name: `${first} ${last}`,
          email: `${first}.${last}@${company}.com`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
          plan,
          company,
        },
      }),
      activity: identified ? activity : activity * 0.4,
      agent: pick(USER_AGENTS, rnd),
      country: pick(COUNTRIES, rnd),
      identifiedOnce: false,
    });
  }
  return people;
}

function toDef(el: DemoElement): ElementDef {
  return {
    id: elementId({ kind: el.kind, source: el.source, route: el.route ?? '/', label: el.label }),
    k: el.kind,
    tag: el.tag,
    l: el.label,
    c: el.component,
    s: el.source,
    ...(el.href && { h: el.href }),
  };
}

/** Working-hours-weighted hour of day (UTC). */
function hourOfDay(rnd: () => number): number {
  const r = rnd();
  if (r < 0.75) return 7 + Math.floor(rnd() * 11);
  return Math.floor(rnd() * 24);
}

function startOfDay(ms: number): number {
  return ms - (ms % DAY_MS);
}

function pick<T>(items: readonly T[], rnd: () => number): T {
  return items[Math.floor(rnd() * items.length)]!;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hex(rnd: () => number, n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(rnd() * 16).toString(16);
  return s;
}

function uuidV4(rnd: () => number): string {
  return `${hex(rnd, 8)}-${hex(rnd, 4)}-4${hex(rnd, 3)}-${(8 + Math.floor(rnd() * 4)).toString(16)}${hex(rnd, 3)}-${hex(rnd, 12)}`;
}

function uuidV7(ms: number, rnd: () => number): string {
  const time = ms.toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8, 12)}-7${hex(rnd, 3)}-${(8 + Math.floor(rnd() * 4)).toString(16)}${hex(rnd, 3)}-${hex(rnd, 12)}`;
}
