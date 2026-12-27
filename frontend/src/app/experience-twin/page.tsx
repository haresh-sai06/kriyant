"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Archive, BookOpen, CheckCircle2, FileUp, Languages, Search, ShieldAlert } from "lucide-react";
import {
  SEED_EXPERIENCE,
  SUPPORTED_LANGUAGES,
  extractDocumentPreview,
  fetchExperience,
  translateExperience,
  type DataSourceMode,
  type DocumentExtractionPreview,
  type ExperienceRecord,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function ExperienceTwinPage() {
  const [records, setRecords] = useState<ExperienceRecord[]>(SEED_EXPERIENCE);
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(SEED_EXPERIENCE[0].id);
  const [targetLang, setTargetLang] = useState("ta-IN");
  const [translated, setTranslated] = useState<{ title: string; summary: string; steps: string[]; provider: string } | null>(null);
  const [translating, setTranslating] = useState(false);

  const [docPreview, setDocPreview] = useState<DocumentExtractionPreview | null>(null);
  const [extracting, setExtracting] = useState(false);

  useEffect(() => {
    let active = true;
    fetchExperience().then((res) => {
      if (!active) return;
      setRecords(res.records);
      setSource(res.source);
    });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        r.faultCode.toLowerCase().includes(q) ||
        r.assetIds.some((a) => a.toLowerCase().includes(q))
    );
  }, [records, query]);

  const selected = useMemo(
    () => records.find((r) => r.id === selectedId) ?? filtered[0] ?? records[0],
    [records, filtered, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setTranslating(true);
    translateExperience(selected, targetLang).then((out) => {
      if (!active) return;
      setTranslated(out);
      setTranslating(false);
    });
    return () => { active = false; };
  }, [selected, targetLang]);

  const handleUpload = async (file?: File) => {
    if (!file) return;
    setExtracting(true);
    const text = await file.text().catch(() => `Uploaded manual ${file.name} bearing vibration check`);
    const preview = await extractDocumentPreview(file.name, text.slice(0, 4000));
    setDocPreview(preview);
    setExtracting(false);
  };

  const handleReview = (id: string, status: ExperienceRecord["status"]) => {
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status, reviewer: "Meena Narayanan (Supervisor)" } : r))
    );
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>INSTITUTIONAL KNOWLEDGE</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Experience Twin & Multilingual SOPs</h1>
          <p className={styles.subtitle}>
            Verified technician lessons, OEM manual extraction via Document Intelligence, semantic search, and 10-language Sarvam Translate side-by-side viewer.
          </p>
        </div>

        <div className={styles.headerActions}>
          <label className={`${styles.btn} ${styles.btnPrimary}`} style={{ cursor: "pointer" }}>
            <FileUp size={13} /> {extracting ? "Extracting…" : "Upload Manual / SOP"}
            <input type="file" accept=".pdf,.txt,.md,.doc,.docx" style={{ display: "none" }} onChange={(e) => handleUpload(e.target.files?.[0])} />
          </label>
        </div>
      </header>

      {/* Document Intelligence Preview */}
      {docPreview && (
        <div className={styles.panel} style={{ marginBottom: 14, borderColor: "var(--t-accent)" }}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Document Intelligence Extraction · {docPreview.fileName}</h3>
            <div className={styles.row}>
              <span className={styles.badge}>{docPreview.provider}</span>
              <span className={styles.badge}>CONF {Math.round(docPreview.confidence * 100)}%</span>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`}
                onClick={() => {
                  const newRec: ExperienceRecord = {
                    id: `EXP-${Math.floor(10 + Math.random() * 89)}`,
                    title: `Extracted SOP: ${docPreview.fileName}`,
                    type: "manual",
                    assetIds: ["M-12"],
                    faultCode: docPreview.faultCodes[0] ?? "FLT-001",
                    language: "en-IN",
                    status: "pending_review",
                    author: "Document Intelligence",
                    updatedAt: "2026-12-27",
                    summary: docPreview.summary,
                    steps: docPreview.repairSteps,
                    safetyWarnings: docPreview.safetyWarnings,
                    spareParts: docPreview.spareParts,
                    citations: [docPreview.fileName],
                  };
                  setRecords((prev) => [newRec, ...prev]);
                  setSelectedId(newRec.id);
                  setDocPreview(null);
                }}
              >
                Save to Review Queue
              </button>
            </div>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.grid3}>
              <div>
                <div className={styles.label}>Fault Codes</div>
                <div className={styles.row}>{docPreview.faultCodes.map((fc) => <span key={fc} className={styles.badge}>{fc}</span>)}</div>
              </div>
              <div>
                <div className={styles.label}>Linked Spare SKUs</div>
                <div className={styles.row}>{docPreview.spareParts.map((sp) => <span key={sp} className={styles.badge}>{sp}</span>)}</div>
              </div>
              <div>
                <div className={styles.label}>Extracted Steps</div>
                <div style={{ fontSize: 12 }}>{docPreview.repairSteps.length} procedural steps ready for supervisor review</div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={styles.splitSide}>
        {/* Semantic Search & Library */}
        <aside className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><BookOpen size={13} /> Knowledge Library ({filtered.length})</h2>
          </div>
          <div className={styles.panelBody} style={{ borderBottom: "1px solid var(--t-rule)", padding: 10 }}>
            <div style={{ position: "relative" }}>
              <Search size={13} style={{ position: "absolute", left: 9, top: 10, color: "var(--t-muted)" }} />
              <input
                className={styles.input}
                style={{ paddingLeft: 28 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Semantic search: bearing, M-12, VIB…"
              />
            </div>
          </div>
          <div>
            {filtered.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`${styles.listItem} ${r.id === selected.id ? styles.listItemActive : ""}`}
                onClick={() => setSelectedId(r.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className={styles.row} style={{ gap: 6 }}>
                    <strong className={styles.num} style={{ fontSize: 11.5 }}>{r.id}</strong>
                    <span className={styles.badge}>{r.type}</span>
                    <span className={`${styles.badge} ${r.status === "pending_review" ? styles.badgeAccent : r.status === "retired" ? styles.badgeMuted : styles.badgeLive}`}>
                      {r.status.replace("_", " ")}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, marginTop: 4, fontWeight: 550 }}>{r.title}</div>
                  <div className={styles.muted} style={{ fontSize: 11, marginTop: 2, fontFamily: "var(--t-mono)" }}>
                    {r.faultCode} · {r.assetIds.join(", ")}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </aside>

        {/* Side-by-side Source & Sarvam Translate Viewer */}
        {selected && (
          <div className={styles.stack}>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <div>
                  <div className={styles.kicker} style={{ marginBottom: 2 }}>
                    {selected.id} · {selected.faultCode} · AUTHOR: {selected.author}
                  </div>
                  <h2 style={{ fontSize: 17, fontWeight: 650, margin: 0 }}>{selected.title}</h2>
                </div>
                <div className={styles.row}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`}
                    disabled={selected.status === "approved"}
                    onClick={() => handleReview(selected.id, "approved")}
                  >
                    <CheckCircle2 size={11} /> Approve
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    disabled={selected.status === "retired"}
                    onClick={() => handleReview(selected.id, "retired")}
                  >
                    <Archive size={11} /> Retire
                  </button>
                </div>
              </div>

              <div className={styles.panelBody}>
                <div className={styles.between} style={{ marginBottom: 12, flexWrap: "wrap" }}>
                  <div className={styles.row}>
                    <Languages size={14} color="var(--t-accent)" />
                    <strong style={{ fontSize: 12 }}>Sarvam Translate Side-by-Side Viewer</strong>
                    <span className={styles.badge}>{translated?.provider ?? "sarvam_mock"}</span>
                  </div>
                  <select
                    className={styles.select}
                    style={{ width: 200, height: 30, padding: "0 8px" }}
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    aria-label="Target translation language"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label}</option>
                    ))}
                  </select>
                </div>

                <div className={styles.grid2}>
                  {/* Source Column */}
                  <div style={{ border: "1px solid var(--t-rule)", padding: 14, background: "var(--t-subtle)" }}>
                    <div className={styles.label}>Source ({selected.language})</div>
                    <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: "0 0 10px" }}>{selected.summary}</p>
                    <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6 }}>
                      {selected.steps.map((s, i) => <li key={i}>{s}</li>)}
                    </ol>
                  </div>

                  {/* Translated Column */}
                  <div style={{ border: "1px solid var(--t-ink)", padding: 14, background: "var(--t-tile)" }}>
                    <div className={styles.label}>Translated ({targetLang})</div>
                    {translating ? (
                      <div className={styles.muted}>Translating via Sarvam Translate…</div>
                    ) : (
                      <>
                        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{translated?.title}</div>
                        <p style={{ fontSize: 12.5, lineHeight: 1.55, margin: "0 0 10px" }}>{translated?.summary}</p>
                        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6 }}>
                          {translated?.steps.map((s, i) => <li key={i}>{s}</li>)}
                        </ol>
                      </>
                    )}
                  </div>
                </div>

                {selected.safetyWarnings.length > 0 && (
                  <div className={styles.notice} style={{ marginTop: 12 }}>
                    <ShieldAlert size={14} color="var(--t-accent)" style={{ flexShrink: 0 }} />
                    <div>
                      <strong>Safety Warnings: </strong>
                      {selected.safetyWarnings.join(" · ")}
                    </div>
                  </div>
                )}

                <div className={styles.row} style={{ marginTop: 12 }}>
                  <span className={styles.label} style={{ margin: 0 }}>Citations:</span>
                  {selected.citations.map((c) => <span key={c} className={styles.badge}>{c}</span>)}
                  <span className={styles.label} style={{ margin: "0 0 0 8px" }}>Spares:</span>
                  {selected.spareParts.map((sp) => <span key={sp} className={`${styles.badge} ${styles.badgeAccent}`}>{sp}</span>)}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
