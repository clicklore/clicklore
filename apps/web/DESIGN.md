# Clicklore design system

A calm, precise, data-dense developer tool, in the spirit of Linear, Vercel and Plausible. The tokens are
CSS variables in `src/app/globals.css`. The marketing site should import the same file, or copy its `:root`
and `.dark` blocks, so both products share one look.

## Color

| Token | Use |
|---|---|
| `--ember` / `--ember-strong` / `--ember-soft` | The **only** accent: primary buttons, active nav, the main chart series, "heat" bars, focus rings. `-strong` is for text and buttons on light backgrounds; `-soft` is for tinted backgrounds. |
| `--friction` / `--friction-soft` | Anything that means users struggled: rage/dead clicks, errors, failed requests. Never use it for decoration. |
| `--friction-2..4` | More rose-family shades, for telling friction types apart in charts and swatches (`FRICTION_COLORS`). |
| `--usage` / `--usage-soft` | Healthy signals: usage rate, "receiving events", identified users. |
| zinc neutrals (`--background`, `--card`, `--muted`, `--border`, …) | Everything else. Cards are white on a near-white background in light mode, and a lifted zinc in dark mode. |
| `--chart-1..5`, `--chart-grid` | Chart series: ember first, then muted zinc tones, then friction and usage. |

Light and dark mode are both first-class, and the default follows the system setting. All colors are OKLCH, so
lightness stays even across hues.

## Type

- **Geist Sans** for UI and **Geist Mono** for code, file paths, routes, selectors and ids. Mono text marks
  something you can copy or paste back into your code.
- Base UI text is 13px (`text-[13px]`). Secondary lines are 11–12px in `text-muted-foreground`. Page titles are
  20px semibold with tight tracking.
- Metrics use `tabular` (tabular-nums) and compact formatting (`1.2K`). Times are relative ("3 hr. ago"), with the
  absolute time available on hover where it matters. Render them with `Ago` / `LocalTime` (`components/time.tsx`),
  never by formatting on the server: those show the viewer's time zone and stay current. Missing values are `EMPTY`
  ("—", `lib/format.ts`).

## Shape & density

- 1px borders and almost no shadows (`shadow-xs` on inputs and the segmented control only).
- Radii: 6–8px (`--radius: 0.5rem`). Badges are 6px rectangles, not pills.
- Rows are 36–44px tall. Lists show a faint magnitude bar behind each row (`ListRow bar`) instead of a separate
  chart column.
- Tables render on the server; an entire row is the link (`after:absolute after:inset-0`).

## Components (`src/components`)

- `brand/logo.tsx`: cursor and click-spark mark in ember, plus the "Clicklore" wordmark. The favicon is `app/icon.svg`.
- `element-meta.tsx`: kind icons, friction icons and labels, `ElementCell` (label + `Component · file:line` in mono).
- `metrics.tsx`: `UsageBar`, `Delta` (green or red, with `invert` for metrics where lower is better), `Sparkline`
  (server-rendered SVG), `Stat`.
- `list-card.tsx`, `tab-links.tsx`, `table-toolbar.tsx` (URL-driven search and filters), `pagination.tsx`,
  `empty-state.tsx`.
- `charts/*`: Recharts client components with a shared tooltip. Animation is off (data tools shouldn't wiggle).

## Voice

Plain and specific: "Saw → clicked", "Most people who see this never use it". Empty states should explain what
will appear and how to make it appear.
