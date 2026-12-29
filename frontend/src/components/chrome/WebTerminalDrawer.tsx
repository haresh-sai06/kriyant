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
import { useAccount } from "@/components/Session";
import { useEnterprise } from "./EnterpriseProvider";

interface TermLine {
  id: number;
  kind: "out" | "cmd" | "sys" | "ok" | "err" | "muted";
  text: string;
}

export function WebTerminalDrawer() {
  const { terminalOpen, setTerminalOpen, orgId, devRole, session } = useEnterprise();
  const demo = useAccount().preview === true;
  const [local,setLocal]=useState(false);
  const [code,setCode]=useState("");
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

  const allowed=!!orgId&&!!session?.permissions.some(p=>p==="terminal:exec"||p==="*");
  const connect = useCallback(() => {
    wsRef.current?.close();
    wsRef.current=null;
    setLines([]); setHistory([]); setInput(""); setHistoryIdx(-1);
    if (demo) {
      setWsState("connected");
      append("sys", "Simulated terminal. Type help for available commands.");
      return;
    }
    if(!allowed){
      setWsState("fallback");
      append("err",orgId?"Your workspace role does not allow terminal access.":"Create or select a workspace first.");
      return;
    }
    if(location.hostname==="kriyant-studio.vercel.app"){
      setLocal(true);
      setWsState("idle");
      return;
    }
    setWsState("connecting");
    const ws=new WebSocket(getTerminalWsUrl(orgId,devRole));
    wsRef.current=ws;
    const timer=window.setTimeout(()=>{ if(ws.readyState!==WebSocket.OPEN)ws.close(); },8000);
    ws.onmessage=(event)=>{
      if(wsRef.current!==ws)return;
      const frame=JSON.parse(event.data);
      if(frame.type==="banner"){
        setWsState("connected");
        append("ok",frame.data);
        append("sys","Type doctor to check the connection or help for Kriyant commands. To use the same console from your device, run python kriyant_cli.py on Windows or python3 kriyant_cli.py on macOS or Linux from your installation folder.");
      }else if(frame.type==="clear")setLines([]);
      else if(frame.type!=="prompt")append(frame.type==="error"?"err":"out",String(frame.data??""));
    };
    ws.onclose=()=>{
      clearTimeout(timer);
      if(wsRef.current===ws){
        wsRef.current=null;
        setWsState("fallback");
        append("err","Disconnected. Check your session and workspace permissions, then reconnect.");
      }
    };
  },[allowed,append,orgId,devRole,demo]);
  function pairLocal(){
    if(!allowed||!code.trim())return;
    const token=code.trim();
    setCode("");
    setWsState("connecting");
    const ws=new WebSocket("ws://127.0.0.1:18761");
    wsRef.current=ws;
    const timer=setTimeout(()=>ws.close(),45000);
    ws.onopen=()=>ws.send(token);
    ws.onmessage=e=>{
      if(wsRef.current!==ws)return;
      clearTimeout(timer);
      const frame=JSON.parse(e.data);
      if(frame.type==="banner"){
        setWsState("connected");
        append("ok",frame.data);
        append("sys","Confirm each command in the local Python window. Use pwd or cd to check or change folders. Commands run in separate shells.");
      }else append("out",frame.data);
    };
    ws.onclose=()=>{
      clearTimeout(timer);
      if(wsRef.current!==ws)return;
      wsRef.current=null;
      setWsState("fallback");
      append("err","Local connection closed. Restart the helper, allow local network access and paste the new code.");
    };
  }
  useEffect(()=>{
    if(!terminalOpen)return;
    setLocal(false);setCode("");connect();
    return ()=>{const ws=wsRef.current;wsRef.current=null;ws?.close();};
  },[terminalOpen,connect]);
  useEffect(()=>{if(wsState==="connected")inputRef.current?.focus();},[wsState]);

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

  function sendCommand(raw: string) {
    if (!raw.trim()) return;
    append("cmd", `${session?.mode === "enterprise" ? "kriyant>" : "$"} ${raw}`);
    setHistory((prev) => [raw, ...prev.filter((h) => h !== raw)].slice(0, 60));
    setHistoryIdx(-1);

    if (demo) {
      switch (raw.trim()) {
        case "help": append("out", "help  status  pwd  clear"); break;
        case "status": append("out", "Chennai Automotive Plant sandbox ready."); break;
        case "pwd": append("out", "/sandbox"); break;
        case "clear": setLines([]); break;
        default: append("err", "Unknown simulated command. Type help.");
      }
    } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(`${raw}\n`);
    } else {
      append("err","Reconnect before sending commands.");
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
          <span>{local?"Local terminal":session?.mode === "enterprise" ? "Kriyant Ops CLI" : "Enterprise Web Terminal"}</span>
        </span>
        <span className="ent-term-badge" data-live={wsState === "connected"}>
          {wsState === "connected"
            ? "CONNECTED"
            : wsState === "connecting"
            ? "CONNECTING"
            : "DISCONNECTED"}
        </span>
        <span className="ent-term-meta">
          {orgId} · {session?.role}
        </span>

        <div className="ent-term-actions">
          {session?.mode==="local_dev"&&<button type="button" className="ent-term-btn" onClick={sendInterrupt} title="Send Ctrl+C interrupt">
            <Square size={10} /> Ctrl+C
          </button>}
          <button type="button" className="ent-term-btn" onClick={copyOutput} title="Copy output">
            <Copy size={11} /> Copy
          </button>
          <button type="button" className="ent-term-btn" onClick={() => setLines([])} title="Clear terminal">
            <Trash2 size={11} /> Clear
          </button>
          <button type="button" className="ent-term-btn" onClick={()=>{setCode("");connect();}} title="Reconnect WebSocket">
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
        {allowed&&local&&wsState!=="connected"&&<div style={{lineHeight:1.65,padding:8}}>
          <a href="/kriyant_local.py" download style={{color:"inherit",textDecoration:"underline"}}>Download the local helper</a> · Python 3.11+ · Run in your chosen folder<br/>
          <code>python -m pip install websockets==15.0.1</code><br/>
          <code>python kriyant_local.py</code> · Use python3 on macOS/Linux. Allow local network access when prompted.
          <form onSubmit={e=>{e.preventDefault();pairLocal();}}>
            <input type="password" aria-label="Local pairing code" placeholder="One-time code" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)}/>
            <button type="submit" className="ent-term-btn" disabled={!code.trim()||wsState==="connecting"}>Connect locally</button>
          </form>
        </div>}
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
        <span className="ent-term-prompt">{local?"local>":session?.mode === "enterprise" ? "kriyant>" : "ps>"}</span>
        <input disabled={wsState!=="connected"}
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
          placeholder={local?"Type a local command":"Type help for commands"}
          autoComplete="off"
          spellCheck={false}
          aria-label="Terminal command input"
        />
      </form>
    </section>
  );
}
