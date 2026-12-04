/** Settings → Account: who's signed in, log out, change username / password, delete the account. */
import { useState } from "react";
import { Eye, EyeOff, KeyRound, LogOut, Pencil, Trash2 } from "lucide-react";
import type { Me } from "../../shared/types";
import { api } from "../api";
import { useMe } from "../App";
import { Button, Card, Field, Input, Modal, useToast } from "../ui";
import { SettingRow } from "./Row";

type Panel = null | "username" | "password" | "delete";

export function AccountCard() {
  const { me, logout } = useMe();
  const [panel, setPanel] = useState<Panel>(null);
  const close = () => setPanel(null);

  return (
    <>
      <Card className="divide-y divide-line p-0">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/15 text-[13px] font-semibold uppercase text-accent">
              {me.user.username.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-medium leading-snug text-fg">{me.user.username}</div>
              <div className="text-[12.5px] text-muted">Signed in on this device</div>
            </div>
          </div>
          <Button variant="secondary" onClick={logout}><LogOut size={14} strokeWidth={1.75} />Log out</Button>
        </div>
        <SettingRow title="Username" description="The name you log in with.">
          <Button variant="secondary" onClick={() => setPanel("username")}><Pencil size={14} strokeWidth={1.75} />Change</Button>
        </SettingRow>
        <SettingRow title="Password" description="Changing it signs you out on your other devices.">
          <Button variant="secondary" onClick={() => setPanel("password")}><KeyRound size={14} strokeWidth={1.75} />Change</Button>
        </SettingRow>
        <SettingRow title="Delete account" description="Permanently deletes your account and your whole plan. This can't be undone.">
          <Button variant="danger" onClick={() => setPanel("delete")}><Trash2 size={14} strokeWidth={1.75} />Delete…</Button>
        </SettingRow>
      </Card>

      {panel === "username" && <UsernameModal onClose={close} />}
      {panel === "password" && <PasswordModal onClose={close} />}
      {panel === "delete" && <DeleteModal onClose={close} />}
    </>
  );
}

function PasswordInput(p: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...p} type={show ? "text" : "password"} className="pr-10" />
      <button type="button" tabIndex={-1} onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-subtle transition hover:text-fg">
        {show ? <EyeOff size={15} strokeWidth={1.75} /> : <Eye size={15} strokeWidth={1.75} />}
      </button>
    </div>
  );
}

/** Shared shell: a form inside a modal with an inline error and a busy state. */
function FormModal({ title, description, submit, danger, canSubmit, onSubmit, onClose, children }: {
  title: string; description: string; submit: string; danger?: boolean; canSubmit: boolean;
  onSubmit: () => Promise<void>; onClose: () => void; children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true); setError(null);
    try { await onSubmit(); } catch (err) { setError((err as Error).message || "Something went wrong"); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={title} description={description}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} disabled={!canSubmit || busy} onClick={() => go()}>{busy ? "Please wait…" : submit}</Button>
      </>}>
      <form onSubmit={go} className="space-y-4">
        {children}
        {error && <p role="alert" className="text-[12.5px] font-medium text-danger">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function UsernameModal({ onClose }: { onClose: () => void }) {
  const { me, refreshMe } = useMe();
  const toast = useToast();
  const [name, setName] = useState(me.user.username);
  const [pw, setPw] = useState("");
  const clean = name.trim();
  return (
    <FormModal title="Change username" description="You'll use the new name the next time you log in." submit="Save username"
      canSubmit={clean.length >= 3 && clean !== me.user.username && pw.length > 0} onClose={onClose}
      onSubmit={async () => {
        await api<Me>("/auth/username", { method: "PUT", body: { username: clean, password: pw } });
        await refreshMe();
        toast("Username changed");
        onClose();
      }}>
      <Field label="New username" help="3–32 characters: letters, digits, '.', '_' or '-'.">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" maxLength={32} />
      </Field>
      <Field label="Current password">
        <PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      </Field>
    </FormModal>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const mismatch = again.length > 0 && next !== again;
  const short = next.length > 0 && next.length < 8;
  return (
    <FormModal title="Change password" description="Your other devices will be signed out. This one stays signed in." submit="Change password"
      canSubmit={cur.length > 0 && next.length >= 8 && next === again} onClose={onClose}
      onSubmit={async () => {
        await api("/auth/password", { method: "PUT", body: { current: cur, next } });
        toast("Password changed");
        onClose();
      }}>
      <Field label="Current password">
        <PasswordInput autoFocus value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
      </Field>
      <Field label="New password" help={short ? <span className="text-danger">At least 8 characters.</span> : "At least 8 characters."}>
        <PasswordInput value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
      </Field>
      <Field label="Repeat new password" help={mismatch ? <span className="text-danger">The passwords don't match.</span> : undefined}>
        <PasswordInput value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      </Field>
    </FormModal>
  );
}

function DeleteModal({ onClose }: { onClose: () => void }) {
  const { me, refreshMe } = useMe();
  const [confirm, setConfirm] = useState("");
  const [pw, setPw] = useState("");
  return (
    <FormModal title="Delete account?" danger submit="Delete my account"
      description="This permanently deletes your account, subjects, topics, goals, notes, deadlines and reminders on every device."
      canSubmit={confirm.trim() === me.user.username && pw.length > 0} onClose={onClose}
      onSubmit={async () => {
        await api("/auth/account", { method: "DELETE", body: { password: pw } });
        try { localStorage.removeItem("planner.look"); } catch { /* ignore */ }
        await refreshMe(); // session is gone, so this shows the login screen
      }}>
      <div className="rounded-lg border border-[color-mix(in_srgb,var(--danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-3.5 py-3 text-[12.5px] leading-relaxed text-fg">
        Want a copy first? Use <b>Export</b> under Backup & sharing before deleting.
      </div>
      <Field label={<>Type <b className="font-semibold text-fg">{me.user.username}</b> to confirm</>}>
        <Input autoFocus value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="none" />
      </Field>
      <Field label="Password">
        <PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      </Field>
    </FormModal>
  );
}
