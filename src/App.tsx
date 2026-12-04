import { createContext, useContext, useEffect, useState, lazy, Suspense } from "react";
import {
  CalendarDays, ChartNoAxesColumn, Flag, Layers, LogOut, Settings2, SquareCheckBig, type LucideIcon,
} from "lucide-react";
import type { Me } from "../shared/types";
import { api } from "./api";
import { Menu, Spinner, ToastProvider, cx } from "./ui";
import Login from "./Login";

const Today = lazy(() => import("./tabs/Today"));
const Calendar = lazy(() => import("./tabs/Calendar"));
const Subjects = lazy(() => import("./tabs/Subjects"));
const Deadlines = lazy(() => import("./tabs/Deadlines"));
const Progress = lazy(() => import("./tabs/Progress"));
const SettingsTab = lazy(() => import("./tabs/Settings"));

export const TABS: { id: string; label: string; Icon: LucideIcon; C: React.ComponentType }[] = [
  { id: "today", label: "Today", Icon: SquareCheckBig, C: Today },
  { id: "calendar", label: "Calendar", Icon: CalendarDays, C: Calendar },
  { id: "subjects", label: "Subjects", Icon: Layers, C: Subjects },
  { id: "deadlines", label: "Deadlines", Icon: Flag, C: Deadlines },
  { id: "progress", label: "Progress", Icon: ChartNoAxesColumn, C: Progress },
  { id: "settings", label: "Settings", Icon: Settings2, C: SettingsTab },
];
export type TabId = "today" | "calendar" | "subjects" | "deadlines" | "progress" | "settings";

/** Logged-in user + settings. `refreshMe()` reloads after settings change. */
const MeCtx = createContext<{ me: Me; refreshMe: () => Promise<void>; logout: () => Promise<void> }>(null as any);
export const useMe = () => useContext(MeCtx);

/** Navigate between tabs. Optional `param` lets a tab deep-link, e.g. go("calendar", "2026-12-10"). */
export function go(tab: TabId, param?: string) {
  location.hash = param ? `${tab}/${param}` : tab;
}
export function useRoute(): { tab: TabId; param: string | undefined } {
  const read = () => {
    const [t, p] = location.hash.replace(/^#/, "").split("/");
    const tab = (TABS.some((x) => x.id === t) ? t : "today") as TabId;
    return { tab, param: p || undefined };
  };
  const [r, setR] = useState(read);
  useEffect(() => {
    const h = () => setR(read());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return r;
}

function applyTheme(theme: string | undefined) {
  const dark = theme === "light" ? false : theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : true;
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a0a0c" : "#f7f7f8");
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const refreshMe = async () => { try { setMe(await api<Me>("/auth/me")); } catch { setMe(null); } };
  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setMe(null); };

  useEffect(() => { refreshMe(); }, []);
  useEffect(() => {
    const h = () => setMe(null);
    window.addEventListener("auth:lost", h);
    return () => window.removeEventListener("auth:lost", h);
  }, []);
  useEffect(() => applyTheme(me?.settings.theme), [me?.settings.theme]);

  return (
    <ToastProvider>
      {me === undefined ? (
        <div className="grid h-full place-items-center"><Spinner /></div>
      ) : me === null ? (
        <Login onDone={setMe} />
      ) : (
        <MeCtx.Provider value={{ me, refreshMe, logout }}>
          <Shell />
        </MeCtx.Provider>
      )}
    </ToastProvider>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return <img src="/icon.svg" width={size} height={size} alt="" className="shrink-0 rounded-[8px]" />;
}

function Shell() {
  const { tab } = useRoute();
  const { me, logout } = useMe();
  const [userBtn, setUserBtn] = useState<HTMLButtonElement | null>(null);
  const [menu, setMenu] = useState(false);
  const Active = TABS.find((t) => t.id === tab)!.C;
  // The calendar is a full-bleed workspace; other tabs are centered documents.
  const fullBleed = tab === "calendar";

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* ── desktop sidebar ── */}
      <nav className="hidden w-[220px] shrink-0 flex-col border-r border-line bg-sunken/60 px-3 pb-3 pt-4 md:flex">
        <div className="mb-5 flex items-center gap-2.5 px-2">
          <Logo size={26} />
          <span className="text-[14px] font-semibold tracking-tight">Planner</span>
        </div>
        <div className="space-y-0.5">
          {TABS.map(({ id, label, Icon }) => (
            <a key={id} href={`#${id}`}
              className={cx("flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition",
                tab === id ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg")}>
              <Icon size={16} strokeWidth={1.75} className={tab === id ? "text-accent" : "text-subtle"} />{label}
            </a>
          ))}
        </div>
        <button ref={setUserBtn} onClick={() => setMenu((m) => !m)}
          className="mt-auto flex h-9 items-center gap-2.5 rounded-lg px-2 text-left text-[13px] text-muted transition hover:bg-hover hover:text-fg">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold uppercase text-accent">
            {me.user.username.slice(0, 1)}
          </span>
          <span className="min-w-0 flex-1 truncate">{me.user.username}</span>
        </button>
        <Menu anchor={userBtn} open={menu} onClose={() => setMenu(false)} items={[
          { label: "Settings", icon: <Settings2 size={15} strokeWidth={1.75} />, onSelect: () => { location.hash = "settings"; } },
          "divider",
          { label: "Log out", icon: <LogOut size={15} strokeWidth={1.75} />, onSelect: logout },
        ]} />
      </nav>

      <main className={cx("min-h-0 flex-1 pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0", fullBleed ? "overflow-hidden" : "overflow-y-auto")}>
        <Suspense fallback={<div className="grid h-40 place-items-center"><Spinner /></div>}>
          <Active />
        </Suspense>
      </main>

      {/* ── mobile tab bar ── */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-line bg-app/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        {TABS.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`}
            className={cx("flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium transition", tab === id ? "text-fg" : "text-subtle")}>
            <Icon size={20} strokeWidth={tab === id ? 2 : 1.6} className={tab === id ? "text-accent" : undefined} />{label}
          </a>
        ))}
      </nav>
    </div>
  );
}
