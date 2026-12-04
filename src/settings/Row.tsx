import { ReactNode, useEffect, useState } from "react";
import { cx } from "../ui";

/** A settings row: title + description on the left, control on the right (stacks on narrow screens when `stack`). */
export function SettingRow({ title, description, children, stack, disabled, className }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; stack?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <div className={cx("flex gap-x-6 gap-y-3 px-5 py-4", stack ? "flex-col sm:flex-row sm:items-center sm:justify-between" : "items-center justify-between",
      disabled && "pointer-events-none opacity-50", className)}>
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium leading-snug text-fg">{title}</div>
        {description && <div className="mt-1 text-[12.5px] leading-relaxed text-muted">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** Compact numeric input with a unit suffix, e.g. [ 5 | min ]. Commits on blur / Enter. */
export function NumberInput({ value, onSave, min, max, unit, label, disabled }: {
  value: number; onSave: (n: number) => void; min: number; max: number; unit: string; label: string; disabled?: boolean;
}) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Math.min(max, Math.max(min, Math.round(Number(v) || 0)));
    setV(String(n));
    if (n !== value) onSave(n);
  };
  return (
    <label className={cx("flex h-8 items-center rounded-lg border border-line bg-surface shadow-[0_1px_2px_rgb(0_0_0/.04)] transition hover:border-line-strong focus-within:border-accent/70 focus-within:ring-3 focus-within:ring-accent/15",
      disabled && "opacity-50")}>
      <input type="number" inputMode="numeric" min={min} max={max} value={v} aria-label={label} disabled={disabled}
        onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="w-9 bg-transparent pl-2 text-right text-[13px] tabular-nums text-fg outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
      <span className="pl-1.5 pr-2.5 text-[12.5px] text-subtle">{unit}</span>
    </label>
  );
}
