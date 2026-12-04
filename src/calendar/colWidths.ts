/** Per-subject column widths, persisted in localStorage ("planner.colWidths": { [subjectId]: px }). */
import { useCallback, useState } from "react";

export const COL_MIN = 120;
export const COL_MAX = 520;
const KEY = "planner.colWidths";

export type ColWidths = Record<number, number>;

function load(): ColWidths {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const out: ColWidths = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === "number" && Number.isFinite(v)) out[Number(k)] = clampWidth(v);
    }
    return out;
  } catch {
    return {};
  }
}

export const clampWidth = (w: number) => Math.round(Math.max(COL_MIN, Math.min(COL_MAX, w)));

export function useColWidths() {
  const [widths, setWidths] = useState<ColWidths>(load);
  const save = useCallback((id: number, w: number | null) => {
    setWidths((prev) => {
      const next = { ...prev };
      if (w == null) delete next[id]; else next[id] = clampWidth(w);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full / disabled */ }
      return next;
    });
  }, []);
  return { widths, save };
}

/**
 * CSS grid template: gutter | subjects | "+ Subject".
 * Every subject column has a fixed width (its resized width, or `colMin`, which the calendar sizes so
 * about 4 fit on a laptop). Columns never stretch to fill the page; the "+ Subject" column takes any space left.
 */
export function gridTemplate(ids: number[], widths: ColWidths, gutter: number, colMin: number, addW: number) {
  // A resized column can be wider than the minimum, never narrower (keeps the max-visible-columns rule).
  const w = (id: number) => Math.max(widths[id] ?? colMin, colMin);
  const cols = ids.map((id) => `${w(id)}px`);
  const template = `${gutter}px ${cols.join(" ")} minmax(${addW}px, 1fr)`;
  const minWidth = gutter + ids.reduce((s, id) => s + w(id), 0) + addW;
  return { template, minWidth };
}
