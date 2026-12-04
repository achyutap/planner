import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Me } from "../shared/types";
import { api, ApiError } from "./api";
import { Button, Field, Input, PasswordInput } from "./ui";

export default function Login({ onDone }: { onDone: (m: Me) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setU] = useState("");
  const [password, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const register = mode === "register";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      onDone(await api<Me>(`/auth/${mode}`, { method: "POST", body: { username: username.trim(), password } }));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Couldn't reach the server. Check your connection.");
    } finally { setBusy(false); }
  }

  return (
    <div className="grid min-h-full place-items-center px-5 py-10">
      <div className="w-full max-w-[380px] animate-rise">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/icon.svg" className="mb-6 h-11 w-11 rounded-xl shadow-card" alt="" />
          <h1 className="font-display text-[40px] leading-[1.05] text-fg">{register ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-3 max-w-[32ch] text-[13.5px] leading-relaxed text-muted">
            {register ? "Plan your subjects, get reminded, keep a record." : "Log in to see today's plan."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-5 rounded-[14px] bg-surface p-6 shadow-card">
          <Field label="Username" help={register ? "3–32 characters: letters, numbers, . _ -" : undefined}>
            <Input value={username} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none"
              spellCheck={false} required minLength={3} maxLength={32} autoFocus />
          </Field>
          <Field label="Password" help={register ? "At least 8 characters." : undefined}>
            <PasswordInput value={password} onChange={(e) => setP(e.target.value)}
              autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : 1} />
          </Field>
          {err && <p role="alert" className="rounded-[10px] bg-danger/[.08] px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">{err}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Log in"}
            {!busy && <ArrowRight size={16} strokeWidth={2} />}
          </Button>
        </form>

        <p className="mt-6 text-center text-[13px] text-muted">
          {register ? "Already have an account?" : "New here?"}{" "}
          <button type="button" className="font-medium text-fg underline decoration-line-strong underline-offset-4 transition hover:decoration-fg"
            onClick={() => { setMode(register ? "login" : "register"); setErr(""); }}>
            {register ? "Log in" : "Create an account"}
          </button>
        </p>
      </div>
    </div>
  );
}
