# Theme

Tokens live in `src/styles.css` exactly as supplied (light in `:root`, dark in `.dark`, set on `<html>`),
mapped to Tailwind 4 with `@theme inline`. Use utilities such as `bg-card`, `text-muted-foreground`, `border-border`.

## Contrast rules (dark mode)

- `--secondary` (#284167) and `--chart-5` (#3c4c76) are about 1.9:1 on `--card` (#202020). Use them as large fills only,
  never as text or thin lines.
- Emphasis text and links use `text-accent-foreground` (#1e3a8a light, #bfdbfe dark).
- Body text `text-foreground`, secondary text `text-muted-foreground` (4.5:1 or better on cards).
- Primary orange (`--primary`) is for the single main action and the one highlighted value on a tile.

## Charts

No hex values in components. Use `var(--chart-1)`, `var(--border)`, `var(--muted-foreground)`;
shared axis, grid and tooltip helpers are in `components/ui/chart.jsx`.
