import { Check, FileText, GraduationCap, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { nowIn } from "../../shared/dates";
import { useMe } from "../App";
import { Button, Card, PageHeader, SectionLabel, Segmented, Spinner, cx } from "../ui";
import { useSettings } from "../settings/useSettings";
import { NotificationsCard, ScheduleCard } from "../settings/NotificationsCard";
import { PhoneGuide } from "../settings/PhoneGuide";
import { BackupCard } from "../settings/BackupCard";
import { SettingRow } from "../settings/Row";

export default function Settings() {
  const { me, logout } = useMe();
  const { s, save, saving, savedAt } = useSettings();
  const today = nowIn(s.tz).date;

  return (
    <div className="mx-auto max-w-[760px] px-4 py-6 md:px-8 md:py-10">
      <PageHeader title="Settings" description="Changes save automatically."
        actions={
          <span aria-live="polite" className={cx("inline-flex items-center gap-1.5 text-[12.5px] transition-opacity duration-300",
            saving || savedAt ? "opacity-100" : "opacity-0", saving ? "text-subtle" : "text-muted")}>
            {saving ? <><Spinner size={12} />Saving</> : <><Check size={14} strokeWidth={2} className="text-success" />Saved</>}
          </span>
        } />

      <SectionLabel>Reminder schedule</SectionLabel>
      <ScheduleCard s={s} save={save} />

      <SectionLabel>Appearance</SectionLabel>
      <Card className="divide-y divide-line p-0">
        <SettingRow title="Style" description="Satin Slate is soft matte slate. Monochrome Pro is crisp black and white." stack>
          <div className="w-full sm:w-[264px]">
            <Segmented value={s.style} onChange={(style) => save({ style })} options={[
              { value: "satin", label: "Satin Slate" },
              { value: "mono", label: "Monochrome" },
            ]} />
          </div>
        </SettingRow>
        <SettingRow title="Mode" description="System follows your device's light or dark setting." stack>
          <div className="w-full sm:w-[264px]">
            <Segmented value={s.theme} onChange={(theme) => save({ theme })} options={[
              { value: "light", label: "Light", icon: <Sun size={14} strokeWidth={1.75} /> },
              { value: "dark", label: "Dark", icon: <Moon size={14} strokeWidth={1.75} /> },
              { value: "system", label: "System", icon: <Monitor size={14} strokeWidth={1.75} /> },
            ]} />
          </div>
        </SettingRow>
      </Card>

      <SectionLabel>Notifications</SectionLabel>
      <NotificationsCard s={s} save={save} />
      <div className="mt-3"><PhoneGuide /></div>

      <SectionLabel>Help</SectionLabel>
      <Card className="divide-y divide-line p-0">
        <SettingRow title="Tutorial" description="A quick guided tour of subjects, topics, Today, deadlines and reminders.">
          <Button variant="secondary" onClick={() => window.dispatchEvent(new Event("planner:tour"))}><GraduationCap size={14} strokeWidth={1.75} />Show tutorial</Button>
        </SettingRow>
        <SettingRow title="User guide" description="Every feature explained, as a PDF you can read or print.">
          <a href="/planner-guide.pdf" target="_blank" rel="noopener" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium text-fg shadow-card transition hover:bg-hover">
            <FileText size={14} strokeWidth={1.75} />Open guide
          </a>
        </SettingRow>
      </Card>

      <SectionLabel>Backup & sharing</SectionLabel>
      <BackupCard today={today} />

      <SectionLabel>Account</SectionLabel>
      <Card className="p-0">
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
      </Card>
    </div>
  );
}
