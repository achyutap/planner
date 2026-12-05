import { useRef, useState } from "react";
import { Download, FileJson, Upload } from "lucide-react";
import type { ExportFile } from "../../shared/types";
import { api, invalidate } from "../api";
import { isApp, native } from "../native";
import { useMe } from "../App";
import { Button, Card, Modal, Segmented, useConfirm, useToast } from "../ui";
import { fullDate, plural } from "../today/format";
import { SettingRow } from "./Row";

type Pending = { name: string; file: ExportFile };

function validate(x: unknown): ExportFile {
  const f = x as ExportFile;
  if (!f || typeof f !== "object" || (f.app !== "planner" && f.app !== "study-planner")) throw new Error("That isn't a Planner backup file.");
  if (f.version !== 1) throw new Error(`Unsupported backup version (${String(f.version)}).`);
  for (const k of ["subjects", "topics", "entries", "events"] as const) {
    if (!Array.isArray(f[k])) throw new Error(`The backup is missing "${k}".`);
  }
  return f;
}

export function BackupCard({ today }: { today: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { refreshMe } = useMe();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");

  const doExport = async () => {
    setBusy(true);
    try {
      const data = await api<ExportFile>("/export");
      const text = JSON.stringify(data, null, 2);
      if (isApp()) { native.saveFile(`planner-backup-${today}.json`, "application/json", text); return; } // no downloads in the app
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `planner-backup-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const file = validate(JSON.parse(await f.text()));
      setMode("merge");
      setPending({ name: f.name, file });
    } catch (e) {
      toast(e instanceof SyntaxError ? "Couldn't read that file (not valid JSON)." : (e as Error).message, "err");
    } finally {
      if (input.current) input.current.value = "";
    }
  };

  const doImport = async () => {
    if (!pending) return;
    if (mode === "replace") {
      const ok = await confirm({
        title: "Replace your whole plan?", danger: true, confirm: "Replace everything",
        body: "Your current subjects, topics, notes, events and settings will be permanently deleted. Export a backup first if you might want them.",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const r = await api<{ ok: true; subjects: number; topics: number; events: number }>("/import", {
        method: "POST", body: { file: pending.file, mode },
      });
      invalidate();
      await refreshMe();
      toast(`Imported ${plural(r.subjects, "subject")}, ${plural(r.topics, "topic")}, ${plural(r.events, "event")}`);
      setPending(null);
    } catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); }
  };

  const f = pending?.file;
  return (
    <Card className="divide-y divide-line p-0">
      <SettingRow title="Export" description="Download your whole plan as a file: subjects, topics, notes, events and settings.">
        <Button variant="secondary" disabled={busy} onClick={doExport}><Download size={15} strokeWidth={1.75} />Export</Button>
      </SettingRow>
      <SettingRow title="Import" description="Restore a backup, or add a plan someone shared with you. You'll see a preview first.">
        <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}><Upload size={15} strokeWidth={1.75} />Import…</Button>
        <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </SettingRow>

      <Modal open={!!pending} onClose={() => setPending(null)} title="Import plan" description="Check what's in the file, then choose how to bring it in."
        footer={<>
          <Button variant="secondary" onClick={() => setPending(null)}>Cancel</Button>
          <Button variant={mode === "replace" ? "danger" : "primary"} disabled={busy} onClick={doImport}>
            {mode === "merge" ? "Add to my plan" : "Replace my plan"}
          </Button>
        </>}>
        {f && (
          <>
            <div className="overflow-hidden rounded-[14px] bg-sunken">
              <div className="flex items-center gap-3 px-4 py-3.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface text-subtle shadow-card"><FileJson size={16} strokeWidth={1.75} /></span>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium">{pending!.name}</div>
                  <div className="text-[12px] text-subtle">Exported {isNaN(Date.parse(f.exported_at)) ? "on an unknown date" : fullDate(f.exported_at.slice(0, 10))}</div>
                </div>
              </div>
              <div className="grid grid-cols-4 divide-x divide-line border-t border-line">
                {([["Subjects", f.subjects.length], ["Topics", f.topics.length], ["Study days", f.entries.length], ["Events", f.events.length]] as const).map(([l, n]) => (
                  <div key={l} className="px-2 py-2.5 text-center">
                    <div className="text-[16px] font-semibold tabular-nums">{n}</div>
                    <div className="text-[11px] text-subtle">{l}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <Segmented value={mode} onChange={setMode} options={[{ value: "merge", label: "Merge" }, { value: "replace", label: "Replace" }]} />
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                {mode === "merge"
                  ? "Adds these subjects, topics and events alongside yours. Nothing of yours is removed."
                  : <><span className="font-medium text-danger">Deletes your current plan</span> and uses this file instead, settings included.</>}
              </p>
            </div>
          </>
        )}
      </Modal>
    </Card>
  );
}
