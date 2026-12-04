import { Circle, CircleAlert, CircleCheck, CircleMinus, Contrast } from "lucide-react";
import type { Status } from "../../shared/types";
import { cx } from "../ui";

export type DayState = Status | "missed" | "planned";

const META: Record<DayState, { label: string; Icon: typeof Circle; cls: string }> = {
  done: { label: "Done", Icon: CircleCheck, cls: "text-success" },
  partial: { label: "Partial", Icon: Contrast, cls: "text-accent" },
  skipped: { label: "Skipped", Icon: CircleMinus, cls: "text-subtle" },
  missed: { label: "Missed", Icon: CircleAlert, cls: "text-warning" },
  pending: { label: "Pending", Icon: Circle, cls: "text-subtle" },
  planned: { label: "Planned", Icon: Circle, cls: "text-subtle" },
};

/** State of a study day, given today's date (past + pending = missed, future = planned). */
export function dayState(status: Status, date: string, today: string): DayState {
  if (status !== "pending") return status;
  if (date < today) return "missed";
  if (date > today) return "planned";
  return "pending";
}

export const dayStateLabel = (s: DayState) => META[s].label;

/** Small lucide status icon (done / partial / skipped / missed / pending). */
export function StatusIcon({ state, size = 14, className }: { state: DayState; size?: number; className?: string }) {
  const { Icon, cls, label } = META[state];
  return <Icon size={size} strokeWidth={1.75} aria-label={label} className={cx("shrink-0", cls, className)} />;
}

/** Icon + label, e.g. for journal rows and search results. */
export function StatusLabel({ state, className }: { state: DayState; className?: string }) {
  const { cls, label } = META[state];
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[12px] font-medium", cls, className)}>
      <StatusIcon state={state} size={13} />{label}
    </span>
  );
}
