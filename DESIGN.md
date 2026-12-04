# Design brief — "premium, calm, precise"

Reference feel: Linear, Things 3, Notion Calendar. Quiet surfaces, crisp type, one accent, color only where it carries meaning (subject colors, status).

## Rules
1. **No emoji anywhere in the UI.** Use `lucide-react` icons: `size={16}` in buttons/controls, `14` in dense rows, `strokeWidth={1.75}`. Icons are `text-subtle` / `text-muted` unless active.
2. **Semantic tokens only** (defined in `src/index.css`): `bg-app` (page), `bg-surface` (cards), `bg-elevated` (popovers/modals), `bg-sunken` (wells, segmented bg), `border-line`, `border-line-strong`, `bg-hover`, `bg-active`, `text-fg`, `text-muted`, `text-subtle`, `bg-accent`/`text-accent`, `text-success`/`warning`/`danger`. Tints: `bg-accent/10`, `color-mix(in srgb, <subject color> 14%, transparent)`. Avoid raw `slate-*`/`indigo-*` classes and `dark:` variants — tokens already switch with the theme.
3. **Type scale:** page title 22px semibold tight; section label 12px uppercase tracking .06em `text-subtle` (use `<SectionLabel>`); body 13–14px; meta 12px `text-muted`/`text-subtle`. Numbers `tabular-nums`.
4. **Shape:** radius 8px controls (`rounded-lg`), 12px cards (`rounded-xl`), 16px modals. 1px `border-line` borders, near-invisible shadow `shadow-[0_1px_2px_rgb(0_0_0/.04)]`. No heavy gradients, no glow except the login ambient.
5. **Density:** comfortable, not airy. Rows 36–44px. Page content `mx-auto max-w-[760px] px-4 py-6 md:px-8 md:py-10`.
6. **Subject color** appears as a small rounded square (`<SubjectTag>`), a 3px left rail, or a soft tint — never large saturated fills behind text.
7. **Status language:** done = filled subject-color checkbox + muted strikethrough text; partial = half-filled; skipped = `text-subtle` + "Skipped" badge; missed (past, never marked) = `text-warning` badge "Missed".
8. **Interactions:** every clickable thing has hover (`hover:bg-hover`) and visible focus. Destructive actions use `useConfirm()` (never `window.confirm`). Mutations give a short toast only when not obvious from the UI.
9. **Empty states:** `<Empty icon={<LucideIcon size={20}/>} title description action/>` — helpful, one clear action.
10. **Mobile first**: tap targets ≥ 36px, modals become bottom sheets (built into `<Modal>`), no hover-only affordances for essential actions.

## Primitives (src/ui.tsx)
`Button` (primary | secondary | ghost | danger; sm | md | lg), `IconButton` (label required), `Input`, `PasswordInput`, `Textarea`, `Select` (native, long lists only), `Dropdown` (custom listbox with color dots — use for subjects, kinds, any short list), `Menu` + `Popover` (portal, anchored), `Field`, `Label`, `Card`, `PageHeader`, `SectionLabel`, `Toggle` (with label/description), `Check`, `Segmented`, `Modal` (title, description, footer), `useConfirm`, `Empty`, `SubjectTag`, `Badge` (tone), `Kbd`, `Spinner`, `useToast`, `cx`.
