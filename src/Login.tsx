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
    <div className="relative grid min-h-full place-items-center overflow-hidden px-5 py-10">
      {/* soft ambient glow */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[-20%] h-[520px] w-[720px] -translate-x-1/2 rounded-full bg-accent/10 blur-[120px]" />

      <div className="relative w-full max-w-[360px] animate-pop">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/icon.svg" className="mb-5 h-11 w-11 rounded-xl shadow-[0_8px_24px_-6px_rgb(0_0_0/.5)]" alt="" />
          <h1 className="text-[22px] font-semibold tracking-tight">{register ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1.5 text-[13.5px] text-muted">
            {register ? "Plan your subjects, get reminded, keep a record." : "Log in to see today's plan."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgb(0_0_0/.04),0_12px_40px_-12px_rgb(0_0_0/.25)]">
          <Field label="Username" help={register ? "3–32 characters: letters, numbers, . _ -" : undefined}>
            <Input value={username} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none"
              spellCheck={false} required minLength={3} maxLength={32} autoFocus />
          </Field>
          <Field label="Password" help={register ? "At least 8 characters." : undefined}>
            <PasswordInput value={password} onChange={(e) => setP(e.target.value)}
              autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : 1} />
          </Field>
          {err && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{err}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Log in"}
            {!busy && <ArrowRight size={16} strokeWidth={2} />}
          </Button>
        </form>

        <p className="mt-5 text-center text-[13px] text-muted">
          {register ? "Already have an account?" : "New here?"}{" "}
          <button type="button" className="font-medium text-fg underline-offset-4 hover:underline"
            onClick={() => { setMode(register ? "login" : "register"); setErr(""); }}>
            {register ? "Log in" : "Create an account"}
          </button>
        </p>
      </div>
    </div>
  );
}
