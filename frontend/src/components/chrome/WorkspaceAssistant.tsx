"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ArrowUp, Sparkles, X } from "lucide-react";
import { enterpriseFetch } from "@/lib/enterpriseApi";
import { fetchExperience, fetchIncidents, fetchMachines, fetchProcessTwin } from "@/lib/twinApi";
import { useEnterprise } from "./EnterpriseProvider";
import styles from "./WorkspaceAssistant.module.css";

const routes = {
  home: "/", machine: "/machine-twin", process: "/process-twin",
  experience: "/experience-twin", factory: "/factory", workspace: "/organisation",
  incidents: "/incidents", handover: "/handover", automations: "/agent-studio",
  integrations: "/integrations",
} as const;

type Plan = {
  action: "navigate" | "inspect" | "draft_lesson" | "reply";
  target: keyof typeof routes;
  reply: string;
  title: string;
  content: string;
};
type Entry = { message: string; reply: string; rows?: string[]; href?: string };

async function inspect(target: Plan["target"]): Promise<string[]> {
  switch (target) {
    case "machine": {
      const data = await fetchMachines();
      if (data.error) throw new Error(data.error);
      return data.machines.slice(0, 8).map(machine => `${machine.name} · ${machine.status}`);
    }
    case "process": {
      const data = await fetchProcessTwin();
      if (data.error) throw new Error(data.error);
      return [
        ...data.shifts.slice(0, 4).map(shift => `${shift.name} · ${shift.window}`),
        ...data.orders.slice(0, 4).map(order => `${order.id} · ${order.status}`),
      ];
    }
    case "experience": {
      const data = await fetchExperience();
      if (data.error) throw new Error(data.error);
      return data.records.slice(0, 8).map(record => `${record.title} · ${record.status.replaceAll("_", " ")}`);
    }
    case "incidents": {
      const data = await fetchIncidents();
      if (data.error) throw new Error(data.error);
      return data.incidents.slice(0, 8).map(incident => `${incident.title} · ${incident.status}`);
    }
    default:
      throw new Error("This view does not support inspection.");
  }
}

export function WorkspaceAssistant({ onClose }: { onClose: () => void }) {
  const { orgId, language } = useEnterprise();
  const router = useRouter();
  const heading = useId();
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<Entry[]>([]);
  const [draft, setDraft] = useState<{ title: string; content: string; language: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!orgId || !message.trim() || busy || draft) return;
    setBusy(true);
    setError("");
    try {
      const plan = await enterpriseFetch<Plan>("/v1/enterprise/assistant/plan", {
        orgId, method: "POST", signal: AbortSignal.timeout(32000),
        body: JSON.stringify({ message: message.trim(), language }),
      });
      const item: Entry = {
        message: message.trim(),
        reply: plan.reply || ({
          navigate: "Opened the workspace view.",
          inspect: "Workspace records",
          draft_lesson: "Review the proposed lesson below.",
          reply: "",
        } as const)[plan.action],
      };
      if (plan.action === "navigate") router.push(routes[plan.target]);
      if (plan.action === "inspect") {
        item.rows = await inspect(plan.target);
        item.href = routes[plan.target];
      }
      if (plan.action === "draft_lesson") {
        setDraft({ title: plan.title, content: plan.content, language });
      }
      setHistory(previous => [...previous, item]);
      setMessage("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The assistant request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveLesson() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      await enterpriseFetch("/v1/enterprise/assistant/lessons", {
        orgId, method: "POST",
        body: JSON.stringify({ title: draft.title, content: draft.content, language_code: draft.language }),
      });
      setHistory(previous => [...previous, {
        message: "", reply: "Lesson saved as pending review.", href: routes.experience,
      }]);
      setDraft(null);
      router.push(routes.experience);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the lesson.");
    } finally {
      setBusy(false);
    }
  }

  return <aside className={styles.panel} aria-labelledby={heading}>
    <header className={styles.header}>
      <h2 id={heading}><Sparkles size={17}/> Workspace assistant</h2>
      <button type="button" onClick={onClose} aria-label="Close assistant"><X size={19}/></button>
    </header>
    <div className={styles.thread} aria-live="polite">
      {!orgId && <p>Select or create a workspace to use the assistant.</p>}
      {orgId && !history.length && <div>
        <p>Open a view, inspect workspace records, or prepare a lesson for review.</p>
        {["Open the 3D factory", "List the machines", "Show the current shifts"].map(example =>
          <button className={styles.example} type="button" key={example} onClick={() => setMessage(example)}>{example}</button>
        )}
      </div>}
      {history.map((entry, index) => <section key={index}>
        {entry.message && <p className={styles.prompt}>{entry.message}</p>}
        <p>{entry.reply}</p>
        {entry.rows && (entry.rows.length ? <ul>{entry.rows.map((row, i) => <li key={i}>{row}</li>)}</ul> : <p>No records found.</p>)}
        {entry.href && <Link href={entry.href}>Open workspace view</Link>}
      </section>)}
      {draft && <section className={styles.draft}>
        <strong>Review lesson before saving</strong>
        <label>Title<input value={draft.title} maxLength={120} onChange={event => setDraft({...draft, title:event.target.value})}/></label>
        <label>Content<textarea rows={5} value={draft.content} maxLength={1800} onChange={event => setDraft({...draft, content:event.target.value})}/></label>
        <div>
          <button type="button" disabled={busy || !draft.title.trim() || !draft.content.trim()} onClick={saveLesson}>Save for review</button>
          <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Discard</button>
        </div>
      </section>}
      {busy && <p>Working…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <form className={styles.composer} onSubmit={submit}>
      <textarea aria-label="Ask the workspace assistant" placeholder="Ask about this workspace" rows={2}
        value={message} maxLength={2500} onChange={event => setMessage(event.target.value)}/>
      <button type="submit" aria-label="Send message" disabled={!orgId || busy || !!draft || !message.trim()}><ArrowUp size={18}/></button>
    </form>
  </aside>;
}
