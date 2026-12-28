"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType, type FormEvent } from "react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { enterpriseApi, enterpriseFetch } from "@/lib/enterpriseApi";
import {
  HOME_POLL_MS,
  HOME_TITLE_ID,
  LIVE_CONNECT_PATH,
  LIVE_DISCOVER_PATH,
  LIVE_WORKSPACE_PATH,
  RETURNING_LINKS,
  acceptDiscovery,
  availableDiscoveries,
  cancelDiscovery,
  cardsFromDiscovery,
  cardsFromWorkspace,
  classifyWriteError,
  connectBodyJson,
  connectionNote,
  errorMessage,
  idleLedger,
  illustrationOffer,
  leaveRequest,
  nextHomeTask,
  type SignalWire,
  noteOutcome,
  noteReload,
  onboardBody,
  onboardRecovery,
  pressSubmit,
  readConnectIds,
  readDiscovery,
  readOnboardResult,
  readWorkspace,
  registrationReport,
  soleChoice,
  submitBlockMessage,
  unconnectedKeys,
  validateWorkspaceNames,
  workspaceIdentity,
  type HomeWorkspace,
  type StagingCard,
  type SubmitLedger,
  type SubmitPhase,
} from "@/lib/spatial/home";
import { applyFocusRing } from "@/lib/spatial/preview";
import styles from "./spatial.module.css";

type SynthProps = {
  open: boolean;
  onClose: () => void;
  onMaterialized: () => void;
  target: { id: string; label: string; industry: string };
};

/**
 * Opt-in home stage. One workspace poll. Discover, connect, and onboard run
 * only from their buttons. A remount does not replay them.
 */
export function HomePreview({ onClassic }: { onClassic: () => void }) {
  const { orgId, orgs, session, language, onboardingRequired, selectOrg } = useEnterprise();
  const view = useSearchParams().get("view") || "";
  const router = useRouter();
  const setup = onboardingRequired || view === "new";
  const [data, setData] = useState<HomeWorkspace | null>(null);
  const [offline, setOffline] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [source, setSource] = useState("");
  const [line, setLine] = useState("");
  const [discovery, setDiscovery] = useState<{ revision: number; source: string; rows: { key: string; label: string; signals: SignalWire[] }[] } | null>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [assetId, setAssetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [writePhase, setWritePhase] = useState<SubmitPhase>("idle");
  const [itIndustry, setItIndustry] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [lineName, setLineName] = useState("");
  const [shapesOpen, setShapesOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [Synth, setSynth] = useState<ComponentType<SynthProps> | null>(null);
  const ledgerRef = useRef<SubmitLedger>(idleLedger());
  const discoveryRevision = useRef(0);
  const pollGeneration = useRef(0);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const dataRef = useRef<HomeWorkspace | null>(null);
  const sourceRef = useRef("");
  const keysRef = useRef<string[]>([]);
  const orgIdRef = useRef(orgId);
  const pendingLand = useRef<{ ids: string[]; keys: string[]; source: string } | null>(null);
  const reloadIntent = useRef(false);
  const writeKind = useRef<"connect" | "onboard" | null>(null);
  const beforeOrgIds = useRef<string[]>([]);
  const [boundOrg, setBoundOrg] = useState(orgId);

  dataRef.current = data;
  sourceRef.current = source;
  keysRef.current = keys;
  orgIdRef.current = orgId;

  if (boundOrg !== orgId) {
    setBoundOrg(orgId);
    setData(null);
    setOffline("");
    setDiscovery(null);
    setKeys([]);
    setAssetId("");
    setNotice("");
    setError("");
    pendingLand.current = null;
    ledgerRef.current = idleLedger();
    setWritePhase("idle");
  }

  function commit(next: SubmitLedger) {
    ledgerRef.current = next;
    setWritePhase(next.phase);
  }

  function beginBusy(): boolean {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  }

  function endBusy() {
    busyRef.current = false;
    setBusy(false);
  }

  function applyArrival(workspace: HomeWorkspace) {
    const pending = pendingLand.current;
    if (pending) {
      pendingLand.current = null;
      const report = registrationReport({
        requestedKeys: pending.keys,
        returnedIds: pending.ids,
        assets: workspace.assets,
        source: pending.source,
      });
      setNotice(report.explain);
      if (report.landId) {
        setAssetId(report.landId);
        setDiscovery(null);
        setKeys([]);
        router.replace("/factory?workflow=review&asset="+encodeURIComponent(report.landId));
      } else if (ledgerRef.current.phase === "succeeded") {
        commit({ ...ledgerRef.current, phase: "failed", reloaded: true });
      }
    }
    if (reloadIntent.current) {
      reloadIntent.current = false;
      commit(noteReload(ledgerRef.current));
      const open = unconnectedKeys(keysRef.current, workspace.assets, sourceRef.current);
      const already = keysRef.current.filter((key) => !open.includes(key));
      if (already.length && !open.length) {
        setNotice(`${already.join(", ")} is already in this workspace read. Nothing was posted again.`);
      } else if (already.length) {
        setKeys(open);
        setNotice(`${already.join(", ")} is already connected. ${open.join(", ")} is still not in this workspace read.`);
      } else {
        setNotice("This workspace read does not list those keys. You can try the connection again.");
      }
    }
    setLine((current) => soleChoice(workspace.lines.map((item) => item.id), current));
    setSource((current) => soleChoice(workspace.sources.map((item) => item.id), current));
  }

  async function pollWorkspace(bound: string, ticket: number, stopped: () => boolean, arm: (run: () => void) => void) {
    try {
      const result = await enterpriseFetch<unknown>(LIVE_WORKSPACE_PATH, { orgId: bound });
      if (stopped() || ticket !== pollGeneration.current || bound !== orgIdRef.current) return;
      const parsed = readWorkspace(result);
      if (!parsed.ok) {
        setOffline(parsed.reason);
        setData(null);
      } else {
        setData(parsed.workspace);
        setOffline("");
        applyArrival(parsed.workspace);
      }
    } catch (caught) {
      if (stopped() || ticket !== pollGeneration.current || bound !== orgIdRef.current) return;
      setOffline(errorMessage(caught));
      setData(null);
    } finally {
      if (!stopped() && ticket === pollGeneration.current) {
        arm(() => {
          void pollWorkspace(bound, ticket, stopped, arm);
        });
      }
    }
  }

  async function submitDiscover() {
    if (!source || !line) return;
    if (!beginBusy()) return;
    const ticket = discoveryRevision.current + 1;
    discoveryRevision.current = ticket;
    const expected = source;
    setError("");
    try {
      const result = await enterpriseFetch<unknown>(`${LIVE_DISCOVER_PATH}${encodeURIComponent(expected)}`, { orgId });
      if (!mounted.current || !acceptDiscovery({ ticket, current: discoveryRevision.current, source: expected, expectedSource: sourceRef.current })) return;
      const parsed = readDiscovery(result);
      if (!parsed.ok) {
        setDiscovery(null);
        setError(parsed.reason);
        return;
      }
      const available = availableDiscoveries(parsed.rows, dataRef.current?.assets ?? [], expected);
      setDiscovery({ revision: ticket, source: expected, rows: available });
      setKeys(available.length === 1 ? [available[0].key] : []);
      if (!available.length) setError("No new assets found on this source.");
    } catch (caught) {
      if (!mounted.current || ticket !== discoveryRevision.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mounted.current && ticket === discoveryRevision.current) endBusy();
    }
  }

  async function submitConnect() {
    if (!discovery || discovery.source !== sourceRef.current) {
      setError("This discovery is stale. Discover again.");
      return;
    }
    const openKeys = unconnectedKeys(keys, dataRef.current?.assets ?? [], source);
    if (!line || !source || !openKeys.length) {
      setError(openKeys.length ? "Choose a line and a source." : "Those assets are already connected in this workspace.");
      return;
    }
    if (!beginBusy()) return;
    const fingerprint = connectBodyJson(source, line, openKeys);
    const decision = pressSubmit(ledgerRef.current, fingerprint);
    commit(decision.ledger);
    if (!decision.post) {
      endBusy();
      setError(submitBlockMessage(decision.reason) ?? "");
      return;
    }
    writeKind.current = "connect";
    const token = decision.ledger.token;
    setError("");
    try {
      const result = await enterpriseFetch<unknown>(LIVE_CONNECT_PATH, { method: "POST", orgId, body: fingerprint });
      if (!mounted.current || ledgerRef.current.token !== token || ledgerRef.current.phase === "left") return;
      const ids = readConnectIds(result);
      if (ids.state === "unknown") {
        commit(noteOutcome(ledgerRef.current, "unknown", token));
        setError("The connection result was not a list of ids. Reload the workspace before trying again.");
        return;
      }
      commit(noteOutcome(ledgerRef.current, "succeeded", token));
      pendingLand.current = { ids: ids.ids, keys: openKeys, source };
      setRefresh((value) => value + 1);
    } catch (caught) {
      if (!mounted.current || ledgerRef.current.token !== token || ledgerRef.current.phase === "left") return;
      const kind = classifyWriteError(caught);
      commit(noteOutcome(ledgerRef.current, kind, token));
      setError(kind === "unknown" ? "The connection result did not arrive. Reload the workspace before trying again." : errorMessage(caught));
    } finally {
      if (mounted.current) endBusy();
    }
  }

  async function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = validateWorkspaceNames(orgName, siteName, lineName);
    if (problem) {
      setError(problem);
      return;
    }
    const body = onboardBody({ org: orgName, site: siteName, line: lineName, it: itIndustry, language });
    if (!beginBusy()) return;
    const decision = pressSubmit(ledgerRef.current, JSON.stringify(body));
    commit(decision.ledger);
    if (!decision.post) {
      endBusy();
      setError(submitBlockMessage(decision.reason) ?? "");
      return;
    }
    writeKind.current = "onboard";
    beforeOrgIds.current = orgs.map((org) => org.id);
    const token = decision.ledger.token;
    setError("");
    try {
      const result = await enterpriseApi.onboardOrg(body);
      if (!mounted.current || ledgerRef.current.token !== token || ledgerRef.current.phase === "left") return;
      const created = readOnboardResult(result);
      if (!created) {
        commit(noteOutcome(ledgerRef.current, "unknown", token));
        setError("The workspace result had no organisation id. Reload organisations before trying again.");
        return;
      }
      commit(noteOutcome(ledgerRef.current, "succeeded", token));
      selectOrg(created.orgId);
      router.replace("/");
    } catch (caught) {
      if (!mounted.current || ledgerRef.current.token !== token || ledgerRef.current.phase === "left") return;
      const kind = classifyWriteError(caught);
      commit(noteOutcome(ledgerRef.current, kind, token));
      setError(kind === "unknown" ? "The workspace result did not arrive. Reload organisations before trying again." : errorMessage(caught));
    } finally {
      if (mounted.current && ledgerRef.current.phase !== "succeeded") endBusy();
    }
  }

  async function reloadOrganisations() {
    const listed = await enterpriseApi.getOrgs();
    if (!mounted.current) return;
    if (listed.offline) {
      setError("The organisation list could not be read. Nothing was submitted again.");
      return;
    }
    commit(noteReload(ledgerRef.current));
    const recovery = onboardRecovery(
      beforeOrgIds.current,
      listed.data.map((org) => ({ id: org.id, name: org.name })),
      orgName,
    );
    if (recovery.action === "select") {
      selectOrg(recovery.orgId);
      router.replace("/");
      return;
    }
    if (recovery.action === "ambiguous") {
      setError("More than one organisation appeared. Choose it from the account control. Nothing was submitted again.");
      return;
    }
    setNotice("The organisation list does not include that workspace. You can submit the setup again.");
  }

  function reloadAuthoritative() {
    if (writeKind.current === "onboard") {
      void reloadOrganisations();
      return;
    }
    reloadIntent.current = true;
    setRefresh((value) => value + 1);
  }

  function retryRead() {
    setRefresh((value) => value + 1);
  }

  function releaseReadBusy() {
    if (ledgerRef.current.phase === "in-flight") return;
    endBusy();
  }

  function changeSource(next: string) {
    discoveryRevision.current = cancelDiscovery(discoveryRevision.current);
    setSource(next);
    setDiscovery(null);
    setKeys([]);
    setError("");
    releaseReadBusy();
  }

  function cancelFound() {
    discoveryRevision.current = cancelDiscovery(discoveryRevision.current);
    setDiscovery(null);
    setKeys([]);
    setError("");
    releaseReadBusy();
  }

  async function openIllustration() {
    const mod = await import("@/components/twins/TwinSynthesizer");
    if (!mounted.current) return;
    setSynth(() => mod.default);
    setModelOpen(true);
  }

  // spatial-effects-start
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      ledgerRef.current = leaveRequest(ledgerRef.current);
      discoveryRevision.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!orgId || setup) return;
    const ticket = ++pollGeneration.current;
    const bound = orgId;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const isStopped = () => stopped;
    const arm = (run: () => void) => {
      timer = setTimeout(run, HOME_POLL_MS);
    };
    void pollWorkspace(bound, ticket, isStopped, arm);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [orgId, setup, refresh]);
  // spatial-effects-end

  const scoped = orgs.find((org) => org.id === orgId) ?? null;
  const identity = workspaceIdentity({
    name: setup ? null : scoped?.name ?? null,
    industry: scoped?.industry ?? null,
  });
  const can = (permission: string) => session?.permissions.some((item) => item === permission || item === "*") ?? false;
  const waiting = !setup && !data;
  const task = waiting
    ? {
        title: offline ? "Readings unavailable" : "Loading workspace",
        detail: offline ? `${offline} Nothing was connected.` : "Reading this workspace. Nothing is being connected.",
      }
    : nextHomeTask({
    hasOrganisation: Boolean(orgId) && !onboardingRequired,
    explicitNew: view === "new" || onboardingRequired,
    canConnect: can("connectors:manage"),
    lines: data?.lines ?? [],
    sources: data?.sources ?? [],
    assetCount: data?.assets.length ?? 0,
    forceConnect: view === "connect",
    lineChosen: Boolean(line),
    sourceChosen: Boolean(source),
    discoveryCount: discovery?.rows.length ?? 0,
    selectedCount: keys.length,
  });
  const selectedSource = data?.sources.find((item) => item.id === source);
  const connectMode = !setup && (view === "connect" || (data != null && data.assets.length === 0));
  const returning = !setup && data != null && data.assets.length > 0 && view !== "connect";
  const visibleCards = connectMode && discovery
    ? cardsFromDiscovery(discovery.rows, selectedSource, Boolean(line))
    : returning && data
      ? cardsFromWorkspace(data)
      : [];
  const selected = data?.assets.find((asset) => asset.id === assetId) ?? null;
  const offer = illustrationOffer({
    canWriteTwins: can("twins:write"),
    assetId: selected?.id ?? null,
    connected: Boolean(selected),
  });

  function exitClassic() {
    onClassic();
    requestAnimationFrame(() => {
      const node = document.getElementById(HOME_TITLE_ID);
      if (node instanceof HTMLElement) applyFocusRing(node);
    });
  }

  return (
    <section className={styles.stage} aria-label="Workspace staging">
      <div className={styles.bar}>
        <p className={styles.kicker}>Enterprise live</p>
        <p className={styles.source}>{identity.name}</p>
        <p className={styles.time}>{identity.industryLabel}</p>
        <button type="button" className={`${styles.barButton} ${styles.classic}`} onClick={exitClassic}>
          Classic view
        </button>
      </div>
      <h1 className={styles.identityTitle}>{task.title}</h1>
      <p className={styles.priority}>{task.detail}</p>
      {error && <p className={styles.message} role="alert">{error}</p>}
      {notice && <p className={styles.message} role="status">{notice}</p>}
      {writePhase === "unknown" && (
        <button type="button" className={styles.barButton} onClick={reloadAuthoritative}>
          Reload before retry
        </button>
      )}
      {setup && (
        <form className={styles.homeForm} onSubmit={submitSetup}>
          <div className={styles.homeActions}>
            <button type="button" className={styles.barButton} aria-pressed={!itIndustry} onClick={() => { setItIndustry(false); setSiteName(""); setLineName(""); }}>
              Manufacturing
            </button>
            <button type="button" className={styles.barButton} aria-pressed={itIndustry} onClick={() => { setItIndustry(true); setSiteName(""); setLineName(""); }}>
              IT infrastructure
            </button>
          </div>
          <label className={styles.homeField}>Organization
            <input required name="org" autoComplete="organization" maxLength={120} value={orgName} onChange={(event) => setOrgName(event.target.value)} />
          </label>
          <div className={styles.homePair}>
            <label className={styles.homeField}>{itIndustry ? "Environment" : "Site"}
              <input required name="site" maxLength={120} value={siteName} onChange={(event) => setSiteName(event.target.value)} />
            </label>
            <label className={styles.homeField}>{itIndustry ? "Cluster" : "Production line"}
              <input required name="line" maxLength={120} value={lineName} onChange={(event) => setLineName(event.target.value)} />
            </label>
          </div>
          <div className={styles.homeActions}>
            {orgs.length > 0 && <Link href="/">Cancel</Link>}
            <button type="submit" className={styles.barButton} disabled={busy || writePhase === "succeeded"}>
              {busy ? "Creating…" : "Continue"}
            </button>
          </div>
        </form>
      )}
      {!setup && !data && !offline && <p>Loading workspace…</p>}
      {!setup && offline && !data && (
        <p className={styles.message} role="alert">
          Readings unavailable. {offline}
          <button type="button" className={styles.barButton} onClick={retryRead}>Retry</button>
        </p>
      )}
      {connectMode && data && can("connectors:manage") && (
        <div className={styles.homeForm}>
          <div className={styles.homePair}>
            <label className={styles.homeField}>Source
              <select value={source} disabled={busy} onChange={(event) => changeSource(event.target.value)}>
                <option value="">Choose a source</option>
                {data.sources.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className={styles.homeField}>Destination
              <select value={line} onChange={(event) => setLine(event.target.value)}>
                <option value="">Choose a line</option>
                {data.lines.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          </div>
          <p>{connectionNote({
            lineCount: data.lines.length,
            sourceCount: data.sources.length,
            lineChosen: Boolean(line),
            sourceChosen: Boolean(source),
            kind: selectedSource?.kind ?? null,
          })}</p>
          {"id" in task && task.id === "no-line" && <p><Link href="/organisation">Organization</Link></p>}
        </div>
      )}
      {connectMode && data && !can("connectors:manage") && <p>Ask a workspace administrator to connect a source.</p>}
      {(connectMode || returning) && data && (
        <div className={returning && selected ? styles.layoutOpen : undefined}>
          <div>
            <button type="button" className={`${styles.barButton} ${styles.shapesToggle}`} aria-expanded={shapesOpen} onClick={() => setShapesOpen((open) => !open)}>
              {shapesOpen ? "Hide shapes" : "Show shapes"}
            </button>
            <ul className={styles.yard} data-open={shapesOpen ? "true" : "false"} aria-label="Equipment shapes">
              {visibleCards.map((card) => (
                <li key={card.id ?? card.key} className={styles.silhouette} data-selected={selected?.id === card.id ? "true" : "false"}>
                  <Silhouette kind={card.silhouette} />
                  <strong>{card.label}</strong>
                  <span>{card.silhouetteLabel}. Illustrative geometry, not a surveyed machine.</span>
                  {connectMode ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={keys.includes(card.key)}
                        onChange={(event) => setKeys((current) => event.target.checked ? [...current, card.key] : current.filter((key) => key !== card.key))}
                      />
                      Select
                    </label>
                  ) : (
                    <button type="button" className={styles.barButton} aria-pressed={selected?.id === card.id} onClick={() => setAssetId(card.id ?? "")}>
                      Select {card.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {!visibleCards.length && (
              <p>
                {connectMode && data.assets.length === 0
                  ? "No equipment is in this workspace."
                  : connectMode
                    ? "Nothing new has been discovered in this view."
                    : "No equipment is in this workspace read."}
              </p>
            )}
            {!!visibleCards.length && (
              <p>Unknown equipment uses a generic placeholder. A shape is not a running motor.</p>
            )}
            <EquipmentTable cards={visibleCards} />
            {connectMode && can("connectors:manage") && (
              <div className={styles.homeActions}>
                {discovery && <button type="button" className={styles.barButton} onClick={cancelFound}>Back</button>}
                <button
                  type="button"
                  className={styles.barButton}
                  disabled={!line || !source || busy || (discovery != null && keys.length === 0)}
                  onClick={discovery ? submitConnect : submitDiscover}
                >
                  {busy ? "Checking…" : discovery ? "Connect selected" : "Discover assets"}
                </button>
              </div>
            )}
            {returning && (
              <ul className={styles.homeLinks}>
                {RETURNING_LINKS.map((link) => (
                  <li key={link.id}><Link href={link.href}>{link.label}</Link></li>
                ))}
              </ul>
            )}
          </div>
          {returning && data && selected && (
            <aside className={styles.sheet} aria-label="Selected equipment">
              <h2 className={styles.sheetTitle}>{selected.label}</h2>
              <p>Source {selected.source || "not on this record"}. {selected.name}</p>
              {selected.mode === "simulated" && <p>Connection mode: Simulated. This does not say a motor is running.</p>}
              <p>{selected.hasModel === true ? "A model file is stored." : selected.hasModel === false ? "No model file is stored." : "A model file is not on this record."}</p>
              <EquipmentTable cards={cardsFromWorkspace({ ...data, assets: [selected] })} />
              {offer.show && (
                <button type="button" className={styles.barButton} onClick={() => void openIllustration()}>
                  Generate illustration
                </button>
              )}
              {offer.show && <p>Generating geometry does not start monitoring and does not connect a source.</p>}
            </aside>
          )}
        </div>
      )}
      {modelOpen && Synth && selected && (
        <Synth
          open
          target={{ id: selected.id, label: selected.label, industry: scoped?.industry || "general" }}
          onClose={() => setModelOpen(false)}
          onMaterialized={() => setRefresh((value) => value + 1)}
        />
      )}
    </section>
  );
}

function Silhouette({ kind }: { kind: StagingCard["silhouette"] }) {
  const label = kind === "generic" ? "Generic crate" : kind;
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true">
      <title>{label}</title>
      {kind === "generic" ? (
        <path d="M20 28 60 12l40 16v28L60 68 20 52Z" fill="none" stroke="currentColor" strokeWidth="2" />
      ) : (
        <path d="M16 50h88M28 50V28h24v22M60 50V18h28v32" fill="none" stroke="currentColor" strokeWidth="2" />
      )}
    </svg>
  );
}

function EquipmentTable({ cards }: { cards: readonly StagingCard[] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.homeTable}>
        <caption>Equipment</caption>
        <thead>
          <tr>
            <th>Equipment</th>
            <th>Source</th>
            <th>Sample time</th>
            <th>Tag</th>
            <th>Unit</th>
            <th>Reading</th>
            <th>Configuration</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((card) => (
            <tr key={`${card.sourceId}:${card.key}`}>
              <td>{card.label}</td>
              <td>{card.sourceName}</td>
              <td>{card.sampleTime}</td>
              <td>{card.tag}</td>
              <td>{card.unit}</td>
              <td>{card.reading}</td>
              <td>{card.missing.length ? card.missing.join(" ") : "Nothing missing on this record."}</td>
              <td>{card.phrase ?? (card.connected ? "Connected" : "Discovered")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
