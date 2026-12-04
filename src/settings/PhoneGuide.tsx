import { ReactNode, useState } from "react";
import { ChevronRight, Smartphone } from "lucide-react";
import { Card, Segmented, cx } from "../ui";
import { isIOS } from "../push";

function Steps({ title, items }: { title: string; items: ReactNode[] }) {
  return (
    <div>
      <div className="text-[12px] font-medium text-subtle">{title}</div>
      <ol className="mt-2.5 space-y-2.5">
        {items.map((s, i) => (
          <li key={i} className="flex gap-3 text-[13px] leading-relaxed text-muted">
            <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line bg-sunken text-[11px] font-semibold tabular-nums text-muted">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const B = ({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>;

/** Collapsible install + reliability guide for Android and iPhone. */
export function PhoneGuide() {
  const [open, setOpen] = useState(false);
  const [os, setOs] = useState<"android" | "ios">(() => (typeof navigator !== "undefined" && isIOS() ? "ios" : "android"));
  return (
    <Card className="p-0">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className={cx("flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-hover", open ? "rounded-t-xl" : "rounded-xl")}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-sunken text-muted">
          <Smartphone size={16} strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-medium">Phone setup guide</span>
          <span className="block text-[12.5px] text-muted">Install the app and make sure reminders always come through.</span>
        </span>
        <ChevronRight size={16} strokeWidth={1.75} className={cx("shrink-0 text-subtle transition", open && "rotate-90")} />
      </button>
      {open && (
        <div className="space-y-5 border-t border-line px-4 py-4">
          <div className="w-52">
            <Segmented size="sm" value={os} onChange={setOs} options={[{ value: "android", label: "Android" }, { value: "ios", label: "iPhone" }]} />
          </div>
          {os === "android" ? (
            <>
              <Steps title="Install and enable" items={[
                <>Open this site in <B>Chrome</B>.</>,
                <>Open the <B>three-dot menu</B> and tap <B>Install app</B> (or Add to Home screen).</>,
                <>Open <B>Planner</B> from your home screen.</>,
                <>Go to <B>Settings</B>, tap <B>Enable on this device</B> and allow notifications.</>,
                <>Tap <B>Send test</B> to check it works.</>,
              ]} />
              <Steps title="Keep Android from delaying reminders" items={[
                <>Android <B>Settings → Apps → Planner</B> (or Chrome) <B>→ Battery → Unrestricted</B>.</>,
                <>For Do Not Disturb: <B>Settings → Do Not Disturb → Apps</B>, then add <B>Planner</B> (or Chrome).</>,
              ]} />
              <p className="text-[12px] leading-relaxed text-subtle">
                Sound follows your phone's ring or silent mode. A web app can't ring through silent.
              </p>
            </>
          ) : (
            <>
              <Steps title="Install and enable (iOS 16.4 or newer)" items={[
                <>Open this site in <B>Safari</B>.</>,
                <>Tap <B>Share</B>, then <B>Add to Home Screen</B>. This is required: Safari tabs can't receive notifications.</>,
                <>Open <B>Planner</B> from the Home Screen and log in.</>,
                <>Go to <B>Settings</B>, tap <B>Enable on this device</B>, then Allow.</>,
                <>Tap <B>Send test</B> to check it works.</>,
              ]} />
              <Steps title="Focus modes" items={[
                <>iPhone <B>Settings → Focus</B>, pick your focus, then <B>Apps</B> and add <B>Planner</B>.</>,
              ]} />
            </>
          )}
        </div>
      )}
    </Card>
  );
}
