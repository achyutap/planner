import { useEffect, useRef, useState } from "react";
import type { Settings } from "../../shared/types";
import { mutate } from "../api";
import { useMe } from "../App";
import { useToast } from "../ui";

/** Local, instantly-updating copy of the user's settings; `save(patch)` persists then refreshes `me`. */
export function useSettings() {
  const { me, refreshMe } = useMe();
  const toast = useToast();
  const [s, setS] = useState<Settings>(me.settings);
  const [saving, setSaving] = useState(0);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const latest = useRef(me.settings);

  useEffect(() => { latest.current = me.settings; setS(me.settings); }, [me.settings]);

  const save = async (patch: Partial<Settings>) => {
    setS((cur) => ({ ...cur, ...patch, notify: { ...cur.notify, ...(patch.notify ?? {}) } }));
    setSaving((n) => n + 1);
    try {
      await mutate("/settings", "PUT", patch);
      await refreshMe();
      setSavedAt(Date.now());
    } catch (e) {
      toast((e as Error).message || "Couldn't save settings", "err");
      setS(latest.current);
    } finally {
      setSaving((n) => n - 1);
    }
  };

  return { s, save, saving: saving > 0, savedAt };
}
