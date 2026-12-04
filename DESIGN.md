# Design brief v2: "Paper & Graphite"

Calm and premium, with an editorial feel. Reference: Craft, Things 3, Amie and fine-press stationery. The app should feel like a well-made paper planner: warm surfaces, real typography, quiet colour and unhurried motion.

**Banned:** neon, glows, saturated blue or violet, heavy gradients, coloured left rails, emoji, loud shadows, bouncy animations.

## Palette (tokens in `src/index.css`; never use raw hex or Tailwind palette classes like `slate-*`)
| token | light ("Paper") | dark ("Graphite") | use |
|---|---|---|---|
| `bg-app` | #f4f2ec | #131210 | page |
| `bg-surface` | #fbfaf6 | #1a1917 | cards, inputs |
| `bg-elevated` | #fffefb | #21201d | popovers, modals |
| `bg-sunken` | #ece9e1 | #0f0e0d | wells, segmented track, notes boxes |
| `border-line` / `border-line-strong` | warm 9% / 16% | bone 7.5% / 13% | hairlines |
| `text-fg` / `text-muted` / `text-subtle` | ink / 60% / 40% | bone | text hierarchy |
| `bg-ink` + `text-ink-fg` | near-black on paper | bone on graphite | **primary buttons**, toggles on, active indicators |
| `accent` | clay #a8603f | clay #d0906c | **sparingly**: today marker, focus ring, selection, small highlights. Never large fills. |
| `success` / `warning` / `danger` | sage / ochre / brick | lifted | status only |

Subject colours are desaturated earth tones (`SUBJECT_COLORS`). Show them as small dots, soft tints (`color-mix(in srgb, <c> 10–14%, transparent)`) or text tinted toward fg (`color-mix(in srgb, <c> 70%, var(--fg))`). Never use a saturated fill behind text, and never a coloured left rail.

## Type
- **Display:** `font-display` (Instrument Serif, weight 400). Use it for page titles (38px), big dates (Today header), modal titles (26px), empty-state headlines (24px), and large stat numbers. Never for body text, buttons or labels.
- **UI and body:** Geist. Body 13–14px. Meta 12px `text-muted`/`text-subtle`. Numbers `tabular-nums`.
- **Section labels:** `<SectionLabel>`, 11px uppercase, tracking .14em, `text-subtle`.

## Shape, depth, motion
- Radius: 10px controls, 14px cards, 20px modals, `rounded-full` for checkboxes, pills and avatars.
- Depth: `shadow-card` (hairline plus a whisper), `shadow-pop`, `shadow-modal`. No `border` together with `shadow-card` (the shadow includes the hairline).
- Space: generous. Page content is `mx-auto max-w-[760px] px-5 py-8 md:px-10 md:py-12`. Rows are 44–52px. Prefer whitespace and hairline dividers over boxes inside boxes.
- Motion: 200ms with the `ease-calm` easing. Use `animate-rise` for page entrance (stagger with `style={{animationDelay}}` ≤ 120ms). Interactions are subtle: hover changes background or border, press is `active:scale-[.985]`.

## Rules
1. Use the `src/ui.tsx` primitives: `Button` (primary is ink), `IconButton`, `Input`, `Field`, `Dropdown`, `TimeSelect`, `DateSelect`, `Popover`, `Menu`, `Modal`, `Card`, `PageHeader`, `SectionLabel`, `Toggle`, `Check` (round), `Segmented`, `Badge`, `SubjectChip`, `SubjectTag`, `Empty`, `Spinner`, `useToast`, `useConfirm`.
2. Icons: lucide-react, `strokeWidth={1.6}` (1.9 when active), size 16 in controls, 14 in dense rows, `text-subtle`/`text-muted` unless active.
3. Status: done = filled subject-colour round check + muted strikethrough; partial = half fill; skipped = `text-subtle` + "Skipped" badge; missed = `warning` badge.
4. Every clickable thing has a hover state and a visible focus state. Use `useConfirm` for destructive actions.
5. Mobile first: tap targets ≥ 40px, modals become bottom sheets, nothing essential is hover-only.
6. Both themes must look intentional. Check light **and** dark.
