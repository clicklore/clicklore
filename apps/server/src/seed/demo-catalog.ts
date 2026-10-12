import type { ElementKind } from '@clicklore/protocol';

/**
 * The fictional product behind the demo data: "Orbit", a small project-management app.
 * Probabilities are per page view in which the element is visible.
 */

export type Route = '/' | '/projects' | '/projects/:id' | '/settings' | '/billing';

export type DemoFriction =
  | { type: 'rage'; rate: number }
  | { type: 'dead'; rate: number }
  | { type: 'failed'; rate: number; status: number; request: string }
  | { type: 'slow'; rate: number; minMs: number; maxMs: number }
  | { type: 'error'; rate: number; message: string; source: string }
  | { type: 'fieldError'; rate: number };

export interface DemoElement {
  key: string;
  /** `null` = shared chrome rendered on every route */
  route: Route | null;
  kind: ElementKind;
  tag: string;
  label: string;
  component: string;
  source: string;
  href?: string;
  visible: number;
  click: number;
  /** label variants carried per click (e.g. list items), first one is the definition label */
  variants?: string[];
  friction?: DemoFriction[];
  /** emits a field_input when clicked */
  field?: boolean;
  /** emits a copy event when clicked */
  copies?: boolean;
  /** custom event emitted after a successful click */
  custom?: string;
  /** route navigated to after a click */
  navigates?: Route;
}

export const ROUTE_TITLES: Record<Route, string> = {
  '/': 'Dashboard · Orbit',
  '/projects': 'Projects · Orbit',
  '/projects/:id': 'Project · Orbit',
  '/settings': 'Settings · Orbit',
  '/billing': 'Billing · Orbit',
};

/** Next-page probabilities; the remainder is "session ends". */
export const TRANSITIONS: Record<Route, Array<[Route, number]>> = {
  '/': [
    ['/projects', 0.45],
    ['/settings', 0.12],
    ['/billing', 0.08],
  ],
  '/projects': [
    ['/projects/:id', 0.55],
    ['/', 0.1],
  ],
  '/projects/:id': [
    ['/projects', 0.3],
    ['/projects/:id', 0.12],
    ['/settings', 0.05],
  ],
  '/settings': [
    ['/', 0.25],
    ['/billing', 0.2],
  ],
  '/billing': [
    ['/settings', 0.2],
    ['/', 0.15],
  ],
};

/** Typical visible time per route (ms) */
export const DWELL: Record<Route, [number, number]> = {
  '/': [6_000, 60_000],
  '/projects': [5_000, 45_000],
  '/projects/:id': [15_000, 240_000],
  '/settings': [10_000, 90_000],
  '/billing': [8_000, 120_000],
};

export const PROJECT_NAMES = [
  'Website redesign',
  'Mobile app',
  'Q4 launch',
  'Onboarding revamp',
  'Data export',
];

export const ELEMENTS: DemoElement[] = [
  // shared chrome
  {
    key: 'notifications',
    route: null,
    kind: 'button',
    tag: 'button',
    label: 'Notifications',
    component: 'TopBar',
    source: 'src/components/TopBar.tsx:22',
    visible: 1,
    click: 0.07,
  },
  {
    key: 'search',
    route: null,
    kind: 'input',
    tag: 'input',
    label: 'Search projects…',
    component: 'SearchBar',
    source: 'src/components/SearchBar.tsx:14',
    visible: 1,
    click: 0.09,
    field: true,
  },
  {
    key: 'help',
    route: null,
    kind: 'link',
    tag: 'a',
    label: 'Help & docs',
    component: 'Sidebar',
    source: 'src/components/Sidebar.tsx:58',
    href: '/docs',
    visible: 0.9,
    click: 0.012,
  },

  // dashboard
  {
    key: 'newProject',
    route: '/',
    kind: 'button',
    tag: 'button',
    label: 'New project',
    component: 'Home',
    source: 'src/pages/Home.tsx:31',
    visible: 0.95,
    click: 0.2,
    custom: 'project_created',
    navigates: '/projects/:id',
  },
  {
    key: 'viewAll',
    route: '/',
    kind: 'link',
    tag: 'a',
    label: 'View all projects',
    component: 'Home',
    source: 'src/pages/Home.tsx:48',
    href: '/projects',
    visible: 0.9,
    click: 0.16,
    navigates: '/projects',
  },
  {
    key: 'invite',
    route: '/',
    kind: 'button',
    tag: 'button',
    label: 'Invite teammate',
    component: 'Home',
    source: 'src/pages/Home.tsx:72',
    visible: 0.7,
    click: 0.006,
  },
  {
    key: 'whatsNew',
    route: '/',
    kind: 'link',
    tag: 'a',
    label: "What's new",
    component: 'Home',
    source: 'src/pages/Home.tsx:90',
    href: '/changelog',
    visible: 0.4,
    click: 0.004,
  },

  // projects
  {
    key: 'createProject',
    route: '/projects',
    kind: 'button',
    tag: 'button',
    label: 'Create project',
    component: 'Projects',
    source: 'src/pages/Projects.tsx:27',
    visible: 0.95,
    click: 0.12,
    custom: 'project_created',
    navigates: '/projects/:id',
  },
  {
    key: 'openProject',
    route: '/projects',
    kind: 'link',
    tag: 'a',
    label: PROJECT_NAMES[0]!,
    variants: PROJECT_NAMES,
    component: 'ProjectCard',
    source: 'src/components/ProjectCard.tsx:19',
    href: '/projects/:id',
    visible: 1,
    click: 0.5,
    navigates: '/projects/:id',
  },
  {
    key: 'filter',
    route: '/projects',
    kind: 'select',
    tag: 'select',
    label: 'Filter by status',
    component: 'Projects',
    source: 'src/pages/Projects.tsx:41',
    visible: 0.95,
    click: 0.08,
  },
  {
    key: 'sort',
    route: '/projects',
    kind: 'select',
    tag: 'select',
    label: 'Sort',
    component: 'Projects',
    source: 'src/pages/Projects.tsx:52',
    visible: 0.95,
    click: 0.04,
  },
  {
    key: 'archive',
    route: '/projects',
    kind: 'menuitem',
    tag: 'div',
    label: 'Archive',
    component: 'ProjectMenu',
    source: 'src/components/ProjectMenu.tsx:33',
    visible: 0.15,
    click: 0.03,
  },

  // project detail
  {
    key: 'tabOverview',
    route: '/projects/:id',
    kind: 'tab',
    tag: 'button',
    label: 'Overview',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:44',
    visible: 1,
    click: 0.18,
  },
  {
    key: 'tabActivity',
    route: '/projects/:id',
    kind: 'tab',
    tag: 'button',
    label: 'Activity',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:45',
    visible: 1,
    click: 0.34,
  },
  {
    key: 'tabSettings',
    route: '/projects/:id',
    kind: 'tab',
    tag: 'button',
    label: 'Settings',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:46',
    visible: 1,
    click: 0.07,
  },
  {
    key: 'exportCsv',
    route: '/projects/:id',
    kind: 'button',
    tag: 'button',
    label: 'Export CSV',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:88',
    visible: 0.85,
    click: 0.12,
    friction: [
      { type: 'dead', rate: 0.6 },
      { type: 'rage', rate: 0.14 },
    ],
  },
  {
    key: 'generateReport',
    route: '/projects/:id',
    kind: 'button',
    tag: 'button',
    label: 'Generate report',
    component: 'ReportPanel',
    source: 'src/components/ReportPanel.tsx:57',
    visible: 0.7,
    click: 0.1,
    custom: 'report_generated',
    friction: [
      { type: 'slow', rate: 0.7, minMs: 650, maxMs: 2600 },
      {
        type: 'error',
        rate: 0.06,
        message: "TypeError: Cannot read properties of undefined (reading 'rows')",
        source: 'src/components/ReportPanel.tsx:63',
      },
    ],
  },
  {
    key: 'share',
    route: '/projects/:id',
    kind: 'button',
    tag: 'button',
    label: 'Share',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:104',
    visible: 0.9,
    click: 0.06,
  },
  {
    key: 'copyLink',
    route: '/projects/:id',
    kind: 'button',
    tag: 'button',
    label: 'Copy link',
    component: 'ShareDialog',
    source: 'src/components/ShareDialog.tsx:51',
    visible: 0.25,
    click: 0.3,
    copies: true,
  },
  {
    key: 'deleteProject',
    route: '/projects/:id',
    kind: 'button',
    tag: 'button',
    label: 'Delete project',
    component: 'ProjectDetail',
    source: 'src/pages/ProjectDetail.tsx:131',
    visible: 0.3,
    click: 0.004,
  },

  // settings
  {
    key: 'displayName',
    route: '/settings',
    kind: 'input',
    tag: 'input',
    label: 'Display name',
    component: 'ProfileForm',
    source: 'src/pages/Settings.tsx:38',
    visible: 1,
    click: 0.24,
    field: true,
  },
  {
    key: 'email',
    route: '/settings',
    kind: 'input',
    tag: 'input',
    label: 'Email',
    component: 'ProfileForm',
    source: 'src/pages/Settings.tsx:47',
    visible: 1,
    click: 0.09,
    field: true,
  },
  {
    key: 'save',
    route: '/settings',
    kind: 'button',
    tag: 'button',
    label: 'Save changes',
    component: 'ProfileForm',
    source: 'src/pages/Settings.tsx:62',
    visible: 0.95,
    click: 0.38,
    friction: [
      { type: 'rage', rate: 0.24 },
      { type: 'dead', rate: 0.12 },
    ],
  },
  {
    key: 'darkMode',
    route: '/settings',
    kind: 'switch',
    tag: 'button',
    label: 'Dark mode',
    component: 'Preferences',
    source: 'src/pages/Settings.tsx:80',
    visible: 0.9,
    click: 0.28,
  },
  {
    key: 'emailNotifications',
    route: '/settings',
    kind: 'checkbox',
    tag: 'input',
    label: 'Email notifications',
    component: 'Preferences',
    source: 'src/pages/Settings.tsx:91',
    visible: 0.85,
    click: 0.07,
  },
  {
    key: 'deleteAccount',
    route: '/settings',
    kind: 'button',
    tag: 'button',
    label: 'Delete account',
    component: 'DangerZone',
    source: 'src/pages/Settings.tsx:120',
    visible: 0.45,
    click: 0.002,
  },

  // billing
  {
    key: 'upgrade',
    route: '/billing',
    kind: 'button',
    tag: 'button',
    label: 'Upgrade to Pro',
    component: 'PlanCard',
    source: 'src/pages/Billing.tsx:34',
    visible: 1,
    click: 0.28,
    friction: [
      { type: 'failed', rate: 0.35, status: 500, request: 'POST /api/billing/checkout' },
      { type: 'rage', rate: 0.08 },
    ],
  },
  {
    key: 'cardNumber',
    route: '/billing',
    kind: 'input',
    tag: 'input',
    label: 'Card number',
    component: 'CardForm',
    source: 'src/components/CardForm.tsx:22',
    visible: 0.8,
    click: 0.26,
    field: true,
    friction: [{ type: 'fieldError', rate: 0.45 }],
  },
  {
    key: 'billingEmail',
    route: '/billing',
    kind: 'input',
    tag: 'input',
    label: 'Billing email',
    component: 'CardForm',
    source: 'src/components/CardForm.tsx:31',
    visible: 0.8,
    click: 0.14,
    field: true,
  },
  {
    key: 'downloadInvoice',
    route: '/billing',
    kind: 'link',
    tag: 'a',
    label: 'Download invoice',
    component: 'Invoices',
    source: 'src/pages/Billing.tsx:71',
    href: '/billing/invoices/:id',
    visible: 0.6,
    click: 0.05,
  },
  {
    key: 'cancelPlan',
    route: '/billing',
    kind: 'button',
    tag: 'button',
    label: 'Cancel plan',
    component: 'PlanCard',
    source: 'src/pages/Billing.tsx:88',
    visible: 0.7,
    click: 0.008,
  },
];

/** The payment form itself (target of form_submit / form_abandon). */
export const CARD_FORM: DemoElement = {
  key: 'cardForm',
  route: '/billing',
  kind: 'form',
  tag: 'form',
  label: 'Payment details',
  component: 'CardForm',
  source: 'src/components/CardForm.tsx:12',
  visible: 0,
  click: 0,
};

export const USER_AGENTS = [
  {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    browser: 'Chrome',
    os: 'macOS',
    device: 'desktop',
    screen: [1512, 982],
  },
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    browser: 'Chrome',
    os: 'Windows',
    device: 'desktop',
    screen: [1920, 1080],
  },
  {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
    browser: 'Safari',
    os: 'macOS',
    device: 'desktop',
    screen: [1440, 900],
  },
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
    browser: 'Edge',
    os: 'Windows',
    device: 'desktop',
    screen: [1536, 864],
  },
  {
    ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0',
    browser: 'Firefox',
    os: 'Linux',
    device: 'desktop',
    screen: [2560, 1440],
  },
  {
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
    browser: 'Safari',
    os: 'iOS',
    device: 'mobile',
    screen: [393, 852],
  },
  {
    ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
    browser: 'Chrome',
    os: 'Android',
    device: 'mobile',
    screen: [412, 915],
  },
] as const;

export const COUNTRIES = ['PL', 'DE', 'US', 'GB', 'FR', 'NL', 'SE', 'ES', 'US', 'US', 'DE', 'CA'];
export const TIMEZONES: Record<string, string> = {
  PL: 'Europe/Warsaw',
  DE: 'Europe/Berlin',
  US: 'America/New_York',
  GB: 'Europe/London',
  FR: 'Europe/Paris',
  NL: 'Europe/Amsterdam',
  SE: 'Europe/Stockholm',
  ES: 'Europe/Madrid',
  CA: 'America/Toronto',
};
export const REFERRERS = [
  'https://www.google.com/',
  'https://github.com/',
  'https://news.ycombinator.com/',
  'https://www.linkedin.com/',
];
export const FIRST_NAMES = [
  'Anna',
  'Jakub',
  'Maja',
  'Liam',
  'Emma',
  'Noah',
  'Olivia',
  'Lucas',
  'Sofia',
  'Mateo',
  'Zofia',
  'Jan',
  'Mia',
  'Elias',
  'Hanna',
  'Oskar',
  'Lena',
  'Felix',
  'Ava',
  'Leo',
];
export const LAST_NAMES = [
  'Nowak',
  'Kowalski',
  'Schmidt',
  'Smith',
  'Martin',
  'Johansson',
  'Garcia',
  'Rossi',
  'Müller',
  'Dubois',
  'Brown',
  'Wiśniewski',
  'Jensen',
  'Novak',
];
export const COMPANIES = [
  'acme',
  'globex',
  'initech',
  'umbrella',
  'hooli',
  'vandelay',
  'stark',
  'wayne',
];
