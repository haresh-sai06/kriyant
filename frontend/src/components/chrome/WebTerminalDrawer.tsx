"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Copy,
  RefreshCw,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from "lucide-react";
import { getTerminalWsUrl } from "@/lib/enterpriseApi";
import { useEnterprise } from "./EnterpriseProvider";

interface TermLine {
  id: number;
  kind: "out" | "cmd" | "sys" | "ok" | "err" | "muted";
  text: string;
}

const LOCAL_HELP = [
  "Kriyant Ops CLI (Local Fallback — Core API WS unreachable)",
  "Commands: help | status | gateways | connectors | incidents | kg impact <asset> | clear",
  "Tip: Start `python run_enterprise.py` to attach a live PowerShell / Kriyant Ops WebSocket shell.",
].join("\n");

export function WebTerminalDrawer() {
  const { terminalOpen, setTerminalOpen, orgId, devRole, session } = useEnterprise();
  const [height, setHeight] = useState(290);
  const [wsState, setWsState] = useState<"idle" | "connecting" | "connected" | "fallback">("idle");
  const [lines, setLines] = useState<TermLine[]>([]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const wsRef = useRef<WebSocket | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lineIdRef = useRef(1);
  const draggingRef = useRef(false);

  const append = useCallback((kind: TermLine["kind"], text: string) => {
    const id = lineIdRef.current++;
    setLines((prev) => [...prev.slice(-600), { id, kind, text }]);
  }, []);

  const connect = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setWsState("connecting");
    const url = getTerminalWsUrl(orgId, devRole);
    append("sys", `Connecting to ${url} …`);

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      const timer = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
        }
      }, 3500);

      ws.onopen = () => {
        window.clearTimeout(timer);
        setWsState("connected");
        append(
          "ok",
          `Connected (${session?.mode === "enterprise" ? "Enterprise Kriyant Ops CLI" : "Local Dev Terminal"} · role=${devRole} · org=${orgId})`
        );
      };

      ws.onmessage = (event) => {
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (parsed?.output || parsed?.data || parsed?.text) {
            append(parsed.stream === "stderr" ? "err" : "out", String(parsed.output ?? parsed.data ?? parsed.text));
            return;
          }
          if (parsed?.type === "banner" && parsed?.message) {
            append("sys", String(parsed.message));
            return;
          }
        } catch {
          // plain text frame
        }
        append("out", raw);
      };

      ws.onerror = () => {
        window.clearTimeout(timer);
      };

      ws.onclose = () => {
        window.clearTimeout(timer);
        if (wsRef.current === ws) {
          wsRef.current = null;
          setWsState((prev) => {
            if (prev !== "fallback") {
              append("muted", "WebSocket closed — local Ops CLI preview active. Type `help` or click Reconnect.");
            }
            return "fallback";
          });
        }
      };
    } catch {
      setWsState("fallback");
      append("err", "Unable to open WebSocket — using local Ops CLI fallback.");
    }
  }, [append, devRole, orgId, session?.mode]);

  useEffect(() => {
    if (terminalOpen) {
      if (wsState === "idle") connect();
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [terminalOpen, wsState, connect]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [lines]);

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!draggingRef.current) return;
      const next = Math.min(Math.max(window.innerHeight - e.clientY, 160), window.innerHeight - 110);
      setHeight(next);
    }
    function onMouseUp() {
      draggingRef.current = false;
    }
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  function runFallbackCommand(cmd: string) {
    const trimmed = cmd.trim();
    const lower = trimmed.toLowerCase();
    if (lower === "clear") {
      setLines([]);
      return;
    }
    if (lower === "help") {
      append("sys", LOCAL_HELP);
    } else if (lower === "status") {
      append(
        "ok",
        `org=${orgId} role=${devRole} mode=local_fallback\nedge_gateway=buffered(demo)  agent_service=offline  sap_odata=sandbox`
      );
    } else if (lower === "gateways") {
      append("out", "gw-chn-01  online    10.24.12.14  buffer=14/250000\ngw-pnq-01  buffered  10.31.8.22   buffer=342/250000");
    } else if (lower === "connectors") {
      append("out", "conn-01 modbus_tcp  127.0.0.1:5020    connected\nconn-10 sap_api     127.0.0.1:8010    connected\nconn-02 opc_ua      10.24.12.41:4840  simulated");
    } else if (lower === "incidents") {
      append("out", "INC-2041  CRITICAL  M-12     spindle vibration > 7.5 mm/s (300s)  [QM-DRAFT-8041]\nINC-2039  MEDIUM    ROB-07   axis-3 torque drift approaching band");
    } else if (lower.startsWith("kg impact")) {
      const asset = trimmed.split(/\s+/)[2] || "M-12";
      append(
        "out",
        `Blast Radius [${asset}]:\n  Downstream: ROB-07, CONV-02 (Line B)\n  Orders at risk: PO-9912, PO-9918 (~₹1.8L/hr downtime)\n  Spares: SKF-22220-E (2 in stock, SAP sandbox)`
      );
    } else {
      append("muted", `Local fallback does not execute '${trimmed}'. Start backend to attach live WS terminal.`);
    }
  }

  function sendCommand(raw: string) {
    if (!raw.trim()) return;
    append("cmd", `${session?.mode === "enterprise" ? "kriyant>" : "$"} ${raw}`);
    setHistory((prev) => [raw, ...prev.filter((h) => h !== raw)].slice(0, 60));
    setHistoryIdx(-1);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(`${raw}\n`);
    } else {
      runFallbackCommand(raw);
    }
    setInput("");
  }

  function sendInterrupt() {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send("\x03");
      append("sys", "^C");
    } else {
      append("sys", "^C (no active remote process)");
    }
  }

  async function copyOutput() {
    const text = lines.map((l) => l.text).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      append("ok", "Copied terminal buffer to clipboard.");
    } catch {
      append("err", "Clipboard write denied by browser.");
    }
  }

  if (!terminalOpen) return null;

  return (
    <section
      className="ent-term-dock"
      style={{ height }}
      aria-label="Interactive Web Terminal"
    >
      <div
        className="ent-term-resize"
        title="Drag to resize terminal"
        onMouseDown={() => {
          draggingRef.current = true;
        }}
      />
      <div className="ent-term-bar">
        <span className="ent-term-title">
          <TerminalIcon size={13} style={{ color: "var(--terminal-accent)" }} />
          <span>{session?.mode === "enterprise" ? "Kriyant Ops CLI" : "Enterprise Web Terminal"}</span>
        </span>
        <span
          className="ent-badge"
          style={{
            height: 18,
            fontSize: 9.5,
            borderColor: wsState === "connected" ? "#2d6a4f" : "#444c54",
            background: wsState === "connected" ? "rgba(92,214,154,0.12)" : "rgba(255,255,255,0.06)",
            color: wsState === "connected" ? "#5cd69a" : "#b4bec6",
          }}
        >
          {wsState === "connected"
            ? "WS LIVE"
            : wsState === "connecting"
            ? "CONNECTING"
            : "LOCAL FALLBACK"}
        </span>
        <span style={{ color: "#6f7a84" }}>
          {orgId} · {devRole}
        </span>

        <div className="ent-term-actions">
          <button type="button" className="ent-term-btn" onClick={sendInterrupt} title="Send Ctrl+C interrupt">
            <Square size={10} /> Ctrl+C
          </button>
          <button type="button" className="ent-term-btn" onClick={copyOutput} title="Copy output">
            <Copy size={11} /> Copy
          </button>
          <button type="button" className="ent-term-btn" onClick={() => setLines([])} title="Clear terminal">
            <Trash2 size={11} /> Clear
          </button>
          <button type="button" className="ent-term-btn" onClick={connect} title="Reconnect WebSocket">
            <RefreshCw size={11} /> Reconnect
          </button>
          <button
            type="button"
            className="ent-term-btn"
            onClick={() => setTerminalOpen(false)}
            aria-label="Close terminal drawer"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div ref={bodyRef} className="ent-term-body">
        {lines.map((line) => (
          <div key={line.id} className={`ent-term-line ${line.kind}`}>
            {line.text}
          </div>
        ))}
      </div>

      <form
        className="ent-term-input-row"
        onSubmit={(e) => {
          e.preventDefault();
          sendCommand(input);
        }}
      >
        <span className="ent-term-prompt">{session?.mode === "enterprise" ? "kriyant>" : "ps>"}</span>
        <input
          ref={inputRef}
          className="ent-term-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              if (history.length === 0) return;
              const next = Math.min(history.length - 1, historyIdx + 1);
              setHistoryIdx(next);
              setInput(history[next] ?? "");
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              if (historyIdx <= 0) {
                setHistoryIdx(-1);
                setInput("");
                return;
              }
              const next = historyIdx - 1;
              setHistoryIdx(next);
              setInput(history[next] ?? "");
            } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
              e.preventDefault();
              sendInterrupt();
            }
          }}
          placeholder="Type command (help, status, gateways, kg impact M-12, clear)…"
          autoComplete="off"
          spellCheck={false}
          aria-label="Terminal command input"
        />
      </form>
    </section>
  );
}
