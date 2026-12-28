"use client";

import { TwinMark } from "@/components/twins/TwinMark";
import { DemoScenario } from "@/components/twins/DemoScenario";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, BookOpen, CheckCircle2, FileUp, Languages, Plus, Search } from "lucide-react";
import {
  SUPPORTED_LANGUAGES,
  createExperience,
  fetchExperience,
  reviewExperience,
  subscribeOrgChanged,
  translateExperience,
  uploadExperienceFile,
  type DataSourceMode,
  type ExperienceRecord,
} from "@/lib/twinApi";
import { KnowledgeSlot } from "@/components/spatial/KnowledgeSlot";
import type { ExperienceItem, KnowledgeActor } from "@/lib/spatial/knowledge";
import styles from "@/components/twins/twins.module.css";

export default function ExperienceTwinPage() {
  const [records, setRecords] = useState<ExperienceRecord[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [statusFilter,setStatusFilter]=useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [page,setPage]=useState({id:"",index:0});
  const [retry,setRetry]=useState(0);
  const [targetLang, setTargetLang] = useState("ta-IN");
  const [translated, setTranslated] = useState<{ sections?:number; sourceText?:string; title?: string; summary?: string; steps?: string[]; provider?: string; error?: string } | null>(null);
  const [translating, setTranslating] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  useEffect(() => {
    function followRibbon() { setShowAdd(location.hash === "#upload"); }
    followRibbon();
    window.addEventListener("hashchange", followRibbon);
    return () => window.removeEventListener("hashchange", followRibbon);
  }, []);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<"sop" | "manual" | "lesson">("lesson");
  const [newAsset, setNewAsset] = useState("");
  const [newLang, setNewLang] = useState("en-IN");
  const [newContent, setNewContent] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const [docPreview, setDocPreview] = useState<{
    fileName: string;
    extraction: NonNullable<Awaited<ReturnType<typeof uploadExperienceFile>>["extracted"]>;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const uploadInput = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await fetchExperience();
    setRecords(res.records);
    setSource(res.source);
    setSelectedId((prev) =>
      res.records.some((r) => r.id === prev) ? prev : res.records[0]?.id ?? ""
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const group=records.filter(r=>!statusFilter||r.status===statusFilter);
    if (!q) return group;
    return group.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        r.faultCode.toLowerCase().includes(q) ||
        r.assetIds.some((a) => a.toLowerCase().includes(q))
    );
  }, [records, query, statusFilter]);

  const selected = useMemo(
    () => filtered.find((r) => r.id === selectedId) ?? filtered[0] ?? null,
    [records, filtered, selectedId]
  );
  const section=page.id===selected?.id?page.index:0;
  const awaitingSourceReview = selected?.extractionProvider === "sarvam_document_ai_live" && selected.status !== "approved";

  useEffect(() => {
    if (!selected || awaitingSourceReview) {
      setTranslated(null);
      setTranslating(false);
      return;
    }
    let active = true;
    setTranslated(null);
    setTranslating(true);
    const timer=setTimeout(()=>void translateExperience(selected.id, targetLang, section).then((out) => {
      if (!active) return;
      setTranslated(out.ok ? out : { error: out.error });
      setTranslating(false);
    }),260);
    return () => { active = false;clearTimeout(timer); };
  }, [selected, targetLang, awaitingSourceReview,section,retry]);

  const handleUpload = async (file?: File) => {
    if (!file) return;
    setExtracting(true);
    setNotice(null);
    setDocPreview(null);
    const up = await uploadExperienceFile(file, newAsset || null, newLang);
    if (!up.ok) {
      setNotice(`Upload failed: ${up.error}`);
    } else {
      setNotice(`Uploaded "${file.name}" into Experience Twin review queue.`);
      if (up.extracted?.pages?.length) {
        setDocPreview({ fileName: file.name, extraction: up.extracted });
      }
      void loadData();
    }
    setExtracting(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    const res = await createExperience({
      title: newTitle.trim(),
      doc_type: newType,
      asset_id: newAsset.trim() || null,
      content: newContent.trim(),
      summary: newContent.trim().slice(0, 200),
      language_code: newLang,
    });
    if (!res.ok) {
      setNotice(`Could not save knowledge record: ${res.error}`);
      return;
    }
    setNewTitle("");
    setNewContent("");
    setNewAsset("");
    setShowAdd(false);
    setNotice("Knowledge record saved to backend review queue.");
    void loadData();
  };

  const handleReview = async (id: string, decision: "approved" | "retired") => {
    const res = await reviewExperience(id, decision);
    if (!res.ok) {
      setNotice(`Review action failed: ${res.error}`);
      return;
    }
    setNotice(`Document ${decision}.`);
    void loadData();
  };

  const spatialActor: KnowledgeActor = {
    userId: "enterprise-user",
    tenantId: "enterprise-org",
    authorized: source === "LIVE",
    canSearchExperience: true,
    canPlayAudio: true,
    canAddLesson: true,
  };
  const spatialExperience: ExperienceItem[] = records.map((r) => ({
    id: r.id,
    tenantId: "enterprise-org",
    sourceRecordId: r.id,
    title: r.title,
    type: r.type,
    assetIds: r.assetIds,
    assetDisplayName: r.assetIds.join(", ") || "Plant-wide",
    component: null,
    symptom: r.faultCode || r.title,
    recordedAt: r.updatedAt,
    reviewState: r.status,
    consentState: "unrecorded",
    originalLanguage: r.language,
    originalText: r.summary || r.content,
    translation: null,
    hasUploadedRecording: false,
    audioUrl: null,
    originalHref: "/experience-twin",
  }));

  return (
    <KnowledgeSlot
      records={spatialExperience}
      actor={spatialActor}
      scopeLabel={`Enterprise (${source})`}
    >
    <div className={styles.page} data-studio="experience">
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>INSTITUTIONAL KNOWLEDGE</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{source}</span>
          </div>
          <h1 className={styles.title}>Knowledge library</h1>
          <p className={styles.subtitle}>Review technician lessons, upload manuals and compare translations.</p>
        </div>

        <TwinMark surface="experience"/>
        <div className={styles.headerActions}>
          <button type="button" className={styles.btn} onClick={() => setShowAdd((v) => !v)}>
            <Plus size={13} /> Add Lesson / SOP
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={extracting}
            onClick={() => uploadInput.current?.click()}>
            <FileUp size={13} /> {extracting ? "Uploading…" : "Upload Manual / SOP"}
          </button>
          <input ref={uploadInput} type="file" accept=".pdf,.txt,.md,.csv" hidden onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void handleUpload(file);
          }} />
        </div>
      </header>
      <DemoScenario onLoad={() => void loadData()} />

      {notice && <div className={styles.notice} style={{ marginBottom: 14 }}><span>{notice}</span></div>}

      {showAdd && (
        <form onSubmit={handleCreate} className={styles.panel} style={{ marginBottom: 14 }}>
          <div className={styles.panelHead}>
            <h3 id="upload" className={styles.panelTitle}>Add Verified Lesson / SOP</h3>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.grid3} style={{ marginBottom: 10 }}>
              <div>
                <label className={styles.label}>Title</label>
                <input className={styles.input} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Hydraulic Seal Inspection SOP" required />
              </div>
              <div>
                <label className={styles.label}>Document Type</label>
                <select className={styles.select} value={newType} onChange={(e) => setNewType(e.target.value as "sop" | "manual" | "lesson")}>
                  <option value="lesson">Technician Lesson</option>
                  <option value="sop">SOP</option>
                  <option value="manual">OEM Manual</option>
                </select>
              </div>
              <div className={styles.grid2}>
                <div>
                  <label className={styles.label}>Asset ID (opt.)</label>
                  <input className={styles.input} value={newAsset} onChange={(e) => setNewAsset(e.target.value)} placeholder="Asset ID" />
                </div>
                <div>
                  <label className={styles.label}>Language</label>
                  <select className={styles.select} value={newLang} onChange={(e) => setNewLang(e.target.value)}>
                    {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <label className={styles.label}>Procedure / Lesson Content</label>
            <textarea className={styles.textarea} value={newContent} onChange={(e) => setNewContent(e.target.value)} placeholder="Step-by-step checks, fault codes, lockout precautions…" required />
            <div className={`${styles.row} ${styles.mtSm}`}>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>Save to Database</button>
              <button type="button" className={styles.btn} onClick={() => setShowAdd(false)}>Discard Draft</button>
            </div>
          </div>
        </form>
      )}

      {docPreview && (
        <div className={`${styles.panel} ${styles.mbMd} ${styles.hudCardAccent}`}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Document Intelligence Extraction · {docPreview.fileName}</h3>
            <span className={styles.badge}>Sarvam Document AI</span>
          </div>
          <div className={styles.panelBody}>
            {docPreview.extraction.status === "partially_completed" && <p>Some pages could not be extracted.</p>}
            {docPreview.extraction.pages?.map((page) => (
              <details key={page.page}>
                <summary>Page {page.page}</summary>
                <p style={{ whiteSpace: "pre-wrap" }}>{page.text}</p>
              </details>
            ))}
          </div>
        </div>
      )}

      {!loading && records.length === 0 ? (
        <div className={styles.panel}>
          <div className={styles.panelBody} style={{ padding: "48px 24px", textAlign: "center" }}>
            <BookOpen size={28} color="var(--t-muted)" />
            <h2 style={{ fontSize: 22, fontWeight: 600, margin: "12px 0 6px" }}>No SOPs or lessons stored yet</h2>
            <p className={styles.muted} style={{ maxWidth: 440, margin: "0 auto 16px" }}>
              Upload a manual or add your team&apos;s first technician lesson to populate the Experience Twin.
            </p>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setShowAdd(true)}>
              <Plus size={13} /> Add First Lesson
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.splitSide}>
          <aside className={styles.panel}>
            <div className={styles.panelHead}>
              <h2 className={styles.panelTitle}><BookOpen size={13} /> Knowledge Library ({filtered.length})</h2>
            </div>
            <div className={styles.panelBody} style={{ borderBottom: "1px solid var(--t-rule)", padding: 10 }}>
              <div style={{ position: "relative" }}>
                <Search size={13} style={{ position: "absolute", left: 9, top: 10, color: "var(--t-muted)" }} />
                <input className={styles.input} style={{ paddingLeft: 28 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SOPs, lessons, tags…" />
              </div>
            </div>
            <div className={styles.filters}>
              {[["","All"],["pending_review","Pending"],["approved","Approved"]].map(([key,label])=>
                <button key={key} type="button" className={styles.btn} aria-pressed={key===statusFilter} onClick={()=>setStatusFilter(key)}>{label}</button>)}
            </div>
            <div className={styles.browse}>
              {!filtered.length&&<p className={styles.panelBody}>No matching records.</p>}
              {filtered.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`${styles.listItem} ${r.id === selected?.id ? styles.listItemActive : ""}`}
                  onClick={() => setSelectedId(r.id)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.row} style={{ gap: 6 }}>
                      <span className={styles.badge}>{r.type}</span>
                      <span className={`${styles.badge} ${r.status === "pending_review" ? styles.badgeAccent : r.status === "approved" ? styles.badgeLive : styles.badgeMuted}`}>
                        {r.status.replace("_", " ")}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, marginTop: 4, fontWeight: 500 }}>{r.title}</div>
                  </div>
                </button>
              ))}
            </div>
          </aside>

          {selected && (
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <div className={styles.kicker} style={{ marginBottom: 2 }}>{selected.id} · {selected.language}</div>
                  <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{selected.title}</h2>
                </div>
                <div className={styles.row}>
                  <button type="button" className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`} disabled={selected.status === "approved"} onClick={() => handleReview(selected.id, "approved")}>
                    <CheckCircle2 size={11} /> Approve
                  </button>
                  <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={selected.status === "retired"} onClick={() => handleReview(selected.id, "retired")}>
                    <Archive size={11} /> Retire
                  </button>
                </div>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.between} style={{ marginBottom: 12 }}>
                  <div className={styles.row}>
                    <Languages size={14} color="var(--t-accent)" />
                    <strong style={{ fontSize: 12 }}>Sarvam Translate Side-by-Side</strong>
                  </div>
                  <select className={styles.select} style={{ width: 190, height: 30, padding: "0 8px" }} id="translate" aria-label="Translation language" value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                    {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                </div>
                <div className={styles.grid2}>
                  <div style={{ border: "1px solid var(--t-rule)", padding: 14, background: "var(--t-subtle)" }}>
                    {(translated?.sections||1)>1&&<div className={styles.row}>
                      <button className={styles.btn} disabled={!section} onClick={()=>setPage({id:selected.id,index:section-1})}>Previous</button>
                      <span>{section+1} / {translated?.sections}</span>
                      <button className={styles.btn} disabled={section+1>=(translated?.sections||1)} onClick={()=>setPage({id:selected.id,index:section+1})}>Next</button>
                    </div>}
                    <div className={styles.label}>Source ({selected.language})</div>
                    <p style={{ fontSize: 13, lineHeight: 1.5, margin: "0 0 8px", whiteSpace: "pre-wrap" }}>{translated?.sourceText || selected.content || selected.summary}</p>
                  </div>
                  <div style={{ border: "1px solid var(--t-ink)", padding: 14, background: "var(--t-tile)" }}>
                    <div className={styles.label}>Translated ({targetLang})</div>
                    {awaitingSourceReview ? (
                      <div className={styles.muted}>Approve the imported source to enable translation.</div>
                    ) : translating ? (
                      <div className={styles.muted}>Translating…</div>
                    ) : translated?.error ? (
                      <div className={styles.muted}>{translated.error} <button className={styles.btn} onClick={()=>setRetry(v=>v+1)}>Retry translation</button></div>
                    ) : (
                      <>
                        <div className={styles.muted}>{translated?.provider==="source"?"Original language":translated?.provider==="cache"?"Saved translation":translated?.provider==="sarvam_translate_live"?"Sarvam · Live translation":""}</div>
                        {translated?.title && <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{translated.title}</div>}
                        <p style={{ fontSize: 13, lineHeight: 1.55, margin: 0 }}>{translated?.summary || "—"}</p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
    </KnowledgeSlot>
  );
}
