import { createContext, useContext, useEffect, useState, lazy, Suspense } from "react";
import {
  CalendarDays, ChartNoAxesColumn, Flag, Layers, LogOut, Moon, Settings2, SquareCheckBig, Sun, type LucideIcon,
} from "lucide-react";
import type { Me } from "../shared/types";
import { api } from "./api";
import { Menu, Spinner, ToastProvider, cx } from "./ui";
import { useSettings } from "./settings/useSettings";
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

function applyTheme(theme: string | undefined, style: string | undefined) {
  const dark = theme === "light" ? false : theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : true;
  const satin = style !== "mono";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.dataset.style = satin ? "satin" : "mono";
  // Remember for the next page load so there's no flash before settings arrive (see index.html).
  try { localStorage.setItem("planner.look", JSON.stringify({ dark, satin })); } catch { /* private mode */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content",
    satin ? (dark ? "#0f1115" : "#eceef2") : (dark ? "#09090b" : "#ffffff"));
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
  useEffect(() => applyTheme(me?.settings.theme, me?.settings.style), [me?.settings.theme, me?.settings.style]);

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
      <nav className="hidden w-[232px] shrink-0 flex-col border-r border-line px-3.5 pb-4 pt-6 md:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Logo size={24} />
          <span className="font-display text-[24px] leading-none text-fg">Planner</span>
        </div>
        <div className="space-y-px">
          {TABS.map(({ id, label, Icon }) => (
            <a key={id} href={`#${id}`}
              className={cx("flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] transition duration-200",
                tab === id ? "bg-surface font-medium text-fg shadow-card" : "text-muted hover:bg-hover hover:text-fg")}>
              <Icon size={16} strokeWidth={tab === id ? 1.9 : 1.6} className={tab === id ? "text-fg" : "text-subtle"} />{label}
            </a>
          ))}
        </div>
        <div className="mt-auto"><ModeToggle /></div>
        <button ref={setUserBtn} onClick={() => setMenu((m) => !m)}
          className="mt-1 flex h-10 items-center gap-2.5 rounded-[10px] px-2 text-left text-[13px] text-muted transition hover:bg-hover hover:text-fg">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-sunken font-display text-[15px] uppercase text-fg shadow-[inset_0_0_0_1px_var(--line)]">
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
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-line bg-app/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden">
        {TABS.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`}
            className={cx("relative flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium transition duration-200", tab === id ? "text-fg" : "text-subtle")}>
            {tab === id && <span className="absolute top-0 h-[2px] w-6 rounded-full bg-fg" />}
            <Icon size={20} strokeWidth={tab === id ? 1.9 : 1.5} />{label}
          </a>
        ))}
      </nav>
    </div>
  );
}

/** Sidebar dark/light switch (desktop). Flips the effective mode and saves it to settings. */
function ModeToggle() {
  const { s, save } = useSettings();
  const dark = s.theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : s.theme !== "light";
  const flip = () => {
    applyTheme(dark ? "light" : "dark", s.style); // instant, before the save round-trip
    save({ theme: dark ? "light" : "dark" });
  };
  return (
    <button onClick={flip} role="switch" aria-checked={dark} title={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="flex h-9 w-full items-center gap-3 rounded-[10px] px-2.5 text-left text-[13.5px] text-muted transition duration-200 hover:bg-hover hover:text-fg">
      {dark ? <Moon size={16} strokeWidth={1.6} className="text-subtle" /> : <Sun size={16} strokeWidth={1.6} className="text-subtle" />}
      <span className="flex-1">Dark mode</span>
      <span className={cx("relative h-[18px] w-[30px] rounded-full transition-colors duration-200", dark ? "bg-ink" : "bg-line-strong")}>
        <span className={cx("absolute top-[2px] h-[14px] w-[14px] rounded-full shadow-[0_1px_2px_rgb(0_0_0/.25)] transition-[left] duration-200 ease-calm",
          dark ? "left-[14px] bg-ink-fg" : "left-[2px] bg-white")} />
      </span>
    </button>
  );
}
