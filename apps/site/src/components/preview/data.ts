/**
 * Sample project shown in the landing-page preview. Fictional app ("Acme Billing"), but every
 * number is internally consistent: usage = clickers / viewers, totals add up across tabs.
 */
import type { DemoElement, FrictionType } from '@/components/element-meta';

export const EL = {
  createInvoice: {
    label: 'Create invoice',
    kind: 'button',
    component: 'InvoiceList',
    source: 'src/pages/Invoices.tsx:58',
  },
  filterStatus: {
    label: 'Filter by status',
    kind: 'select',
    component: 'InvoiceFilters',
    source: 'src/components/InvoiceFilters.tsx:23',
  },
  exportCsv: {
    label: 'Export CSV',
    kind: 'button',
    component: 'ExportDialog',
    source: 'src/components/Export.tsx:42',
  },
  savePrefs: {
    label: 'Save preferences',
    kind: 'button',
    component: 'SettingsPage',
    source: 'src/pages/Settings.tsx:40',
  },
  email: {
    label: 'Email address',
    kind: 'input',
    component: 'ProfileForm',
    source: 'src/pages/Settings.tsx:71',
  },
  upgrade: {
    label: 'Upgrade to Pro',
    kind: 'link',
    track: 'upgrade-cta',
    component: 'BillingBanner',
    source: 'src/components/BillingBanner.tsx:17',
  },
  statusChip: {
    label: 'Paid',
    kind: 'button',
    component: 'StatusChip',
    source: 'src/components/InvoiceTable.tsx:131',
  },
  autoReminders: {
    label: 'Auto-reminders',
    kind: 'switch',
    component: 'SettingsPage',
    source: 'src/pages/Settings.tsx:88',
  },
  bulkEdit: {
    label: 'Bulk edit',
    kind: 'button',
    component: 'InvoiceTable',
    source: 'src/components/InvoiceTable.tsx:204',
  },
  currency: {
    label: 'Default currency',
    kind: 'select',
    component: 'SettingsPage',
    source: 'src/pages/Settings.tsx:64',
  },
  webhook: {
    label: 'Webhook URL',
    kind: 'input',
    component: 'IntegrationsCard',
    source: 'src/pages/Settings.tsx:131',
  },
  exportSchedule: {
    label: 'Export schedule',
    kind: 'select',
    component: 'ExportSettings',
    source: 'src/components/ExportSettings.tsx:19',
  },
} satisfies Record<string, DemoElement>;

export interface FeatureRow {
  id: string;
  element: DemoElement;
  clicks: number;
  clickers: number;
  viewers: number;
  friction: Partial<Record<FrictionType, number>>;
  trend: number[];
}

export const FEATURES: FeatureRow[] = [
  {
    id: 'create',
    element: EL.createInvoice,
    clicks: 6214,
    clickers: 1842,
    viewers: 2106,
    friction: { dead_click: 12 },
    trend: [820, 861, 905, 874, 941, 989, 824],
  },
  {
    id: 'filter',
    element: EL.filterStatus,
    clicks: 2730,
    clickers: 1019,
    viewers: 2088,
    friction: { slow_interaction: 201 },
    trend: [371, 402, 388, 395, 410, 377, 387],
  },
  {
    id: 'export',
    element: EL.exportCsv,
    clicks: 1388,
    clickers: 611,
    viewers: 904,
    friction: { failed_action: 187, rage_click: 33 },
    trend: [142, 151, 198, 224, 236, 219, 218],
  },
  {
    id: 'save',
    element: EL.savePrefs,
    clicks: 902,
    clickers: 548,
    viewers: 1377,
    friction: { rage_click: 61, error_click: 58 },
    trend: [118, 124, 131, 140, 129, 135, 125],
  },
  {
    id: 'email',
    element: EL.email,
    clicks: 841,
    clickers: 702,
    viewers: 1377,
    friction: { field_error: 143 },
    trend: [121, 117, 126, 119, 122, 118, 118],
  },
  {
    id: 'upgrade',
    element: EL.upgrade,
    clicks: 486,
    clickers: 402,
    viewers: 2231,
    friction: {},
    trend: [61, 66, 72, 70, 74, 69, 74],
  },
  {
    id: 'chip',
    element: EL.statusChip,
    clicks: 412,
    clickers: 205,
    viewers: 1988,
    friction: { dead_click: 248 },
    trend: [55, 61, 58, 60, 63, 57, 58],
  },
  {
    id: 'bulk',
    element: EL.bulkEdit,
    clicks: 13,
    clickers: 11,
    viewers: 14,
    friction: {},
    trend: [1, 2, 3, 1, 2, 2, 2],
  },
  {
    id: 'reminders',
    element: EL.autoReminders,
    clicks: 4,
    clickers: 4,
    viewers: 820,
    friction: {},
    trend: [0, 1, 0, 1, 1, 0, 1],
  },
];

export const FRICTION_TOTALS: Record<FrictionType, { events: number; people: number }> = {
  rage_click: { events: 132, people: 71 },
  dead_click: { events: 296, people: 117 },
  error_click: { events: 58, people: 41 },
  failed_action: { events: 187, people: 92 },
  slow_interaction: { events: 233, people: 164 },
  field_error: { events: 143, people: 96 },
};

export interface FrictionRow {
  id: string;
  element: DemoElement;
  type: FrictionType;
  events: number;
  people: number;
  /** what the browser recorded: request, message, duration */
  detail?: string;
}

export const FRICTION_ROWS: FrictionRow[] = [
  {
    id: 'chip-dead',
    element: EL.statusChip,
    type: 'dead_click',
    events: 248,
    people: 97,
    detail: 'no DOM change, navigation or request within 1s',
  },
  {
    id: 'filter-slow',
    element: EL.filterStatus,
    type: 'slow_interaction',
    events: 201,
    people: 151,
    detail: 'median 1.4s to next paint',
  },
  {
    id: 'export-failed',
    element: EL.exportCsv,
    type: 'failed_action',
    events: 187,
    people: 92,
    detail: 'POST /api/exports → 500',
  },
  {
    id: 'email-field',
    element: EL.email,
    type: 'field_error',
    events: 143,
    people: 96,
    detail: "Please include an '@' in the email address.",
  },
  { id: 'save-rage', element: EL.savePrefs, type: 'rage_click', events: 61, people: 38 },
  {
    id: 'save-error',
    element: EL.savePrefs,
    type: 'error_click',
    events: 58,
    people: 41,
    detail: "TypeError: Cannot read properties of undefined (reading 'plan')",
  },
  { id: 'export-rage', element: EL.exportCsv, type: 'rage_click', events: 33, people: 21 },
  {
    id: 'create-dead',
    element: EL.createInvoice,
    type: 'dead_click',
    events: 12,
    people: 9,
    detail: 'no DOM change, navigation or request within 1s',
  },
];
