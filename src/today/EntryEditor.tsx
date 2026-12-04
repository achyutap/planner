import type { DayEntry, Subject, Topic } from "../../shared/types";
import { useApi } from "../api";
import { DayEntryModal } from "../components/DayEntryModal";
import { Modal, Spinner } from "../ui";

export type EntryTarget = { topic_id: number; date: string; entry?: DayEntry };

/**
 * Opens DayEntryModal for a topic-day when only ids are known (Today tab):
 * fetches the Topic + Subject first.
 */
export function EntryEditor({ target, onClose }: { target: EntryTarget | null; onClose: () => void }) {
  const topics = useApi<Topic[]>(target ? "/topics" : null);
  const subjects = useApi<Subject[]>(target ? "/subjects" : null);
  if (!target) return null;
  const topic = topics.data?.find((t) => t.id === target.topic_id);
  const subject = topic && subjects.data?.find((s) => s.id === topic.subject_id);
  if (!topic || !subject) {
    const failed = topics.error || subjects.error || (topics.data && subjects.data);
    return (
      <Modal open onClose={onClose} title="Day notes">
        <div className="grid place-items-center py-8 text-[13px] text-muted">
          {failed ? "Couldn't load this topic." : <Spinner />}
        </div>
      </Modal>
    );
  }
  return <DayEntryModal open onClose={onClose} topic={topic} subject={subject} date={target.date} entry={target.entry} />;
}
