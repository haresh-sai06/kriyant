"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AudioLines,
  BookOpen,
  Bot,
  Box,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Bell,
  ClipboardList,
  Cpu,
  Factory,
  Gauge,
  GitBranch,
  Globe2,
  Home,
  Layers,
  Mic,
  Moon,
  Package,
  PlugZap,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Upload,
  Wrench,
  Zap,
} from "lucide-react";
import { DEV_ROLES, type DevRoleId, type LanguageCode, SUPPORTED_LANGUAGES } from "@/lib/enterpriseApi";
import { AccountMenu } from "@/components/Session";
import { useEnterprise } from "./EnterpriseProvider";

export interface RibbonTab {
  id: string;
  label: string;
  href: string;
  matchPrefixes?: string[];
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  groups: Array<{
    label: string;
    items: Array<{
      label: string;
      href?: string;
      action?: "command" | "terminal" | "refresh" | "voice";
      icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
      accent?: boolean;
    }>;
  }>;
}

export const ENTERPRISE_TABS: RibbonTab[] = [
  {
    id: "home",
    label: "Home",
    href: "/",
    icon: Home,
    groups: [
      {
        label: "Workspace",
        items: [
          { label: "Digital twins", href: "/", icon: Box },
          { label: "Automations", href: "/?view=rules", icon: GitBranch },
          { label: "Incidents", href: "/?view=incidents", icon: Bell },
          { label: "Handover", href: "/operations#handover", icon: ClipboardList },
        ],
      },
      {
        label: "Monitor",
        items: [
          { label: "Overview", href: "/overview", icon: Activity },
          { label: "3D factory", href: "/factory", icon: Factory },
          { label: "Intelligence", href: "/intelligence", icon: Radar },
        ],
      },
      {
        label: "Create",
        items: [
          { label: "Connect source", href: "/?view=connect", icon: PlugZap },
          { label: "Voice command", action: "voice", icon: Mic },
          { label: "Agent Studio", href: "/agent-studio", icon: Bot },
        ],
      },
      {
        label: "System",
        items: [
          { label: "Commands", action: "command", icon: Search },
          { label: "Terminal", action: "terminal", icon: Terminal },
          { label: "Refresh", action: "refresh", icon: RefreshCw },
        ],
      },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    href: "/organisation",
    icon: Building2,
    groups: [
      {
        label: "Structure",
        items: [
          { label: "Hierarchy Tree", href: "/organisation#hierarchy", icon: Layers },
          { label: "New workspace", href: "/?view=new", icon: Building2 },
          { label: "8-Step Onboarding", href: "/organisation?mode=onboarding", icon: Sparkles, accent: true },
        ],
      },
      {
        label: "Governance",
        items: [
          { label: "Role Templates", href: "/administration#roles", icon: ShieldCheck },
          { label: "Process Shifts", href: "/process-twin", icon: CalendarClock },
        ],
      },
    ],
  },
  {
    id: "factory",
    label: "Factory",
    href: "/factory",
    icon: Factory,
    groups: [
      {
        label: "Topology",
        items: [
          { label: "3D Floor View", href: "/factory", icon: Box, accent: true },
          { label: "Knowledge Graph", href: "/factory#graph", icon: GitBranch },
        ],
      },
      {
        label: "Inspection",
        items: [
          { label: "Machine Fleet", href: "/machine-twin", icon: Cpu },
          { label: "Blast Radius", href: "/intelligence#blast-radius", icon: Radar },
        ],
      },
    ],
  },
  {
    id: "machine-twin",
    label: "Machine Twin",
    href: "/machine-twin",
    matchPrefixes: ["/machine"],
    icon: Cpu,
    groups: [
      {
        label: "Diagnostics",
        items: [
          { label: "Health & RUL", href: "/machine-twin", icon: Gauge, accent: true },
          { label: "Drift Workbench", href: "/intelligence", icon: Activity },
        ],
      },
      {
        label: "Sources",
        items: [
          { label: "Connectors", href: "/integrations", icon: PlugZap },
          { label: "Spares Link", href: "/inventory", icon: Package },
        ],
      },
    ],
  },
  {
    id: "experience-twin",
    label: "Experience Twin",
    href: "/experience-twin",
    matchPrefixes: ["/experience"],
    icon: BookOpen,
    groups: [
      {
        label: "Memory",
        items: [
          { label: "Lessons Library", href: "/experience-twin", icon: BookOpen, accent: true },
          { label: "Upload SOP / Manual", href: "/experience-twin#upload", icon: Upload },
        ],
      },
      {
        label: "Multilingual",
        items: [
          { label: "10-Lang Translate", href: "/experience-twin#translate", icon: Globe2 },
          { label: "Shift Handover", href: "/operations#handover", icon: AudioLines },
        ],
      },
    ],
  },
  {
    id: "process-twin",
    label: "Process Twin",
    href: "/process-twin",
    matchPrefixes: ["/process"],
    icon: CalendarClock,
    groups: [
      {
        label: "Operations",
        items: [
          { label: "Shift Calendars", href: "/process-twin", icon: CalendarClock, accent: true },
          { label: "Production Orders", href: "/process-twin#orders", icon: Layers },
        ],
      },
      {
        label: "Coordination",
        items: [
          { label: "Active Workflows", href: "/agent-studio", icon: GitBranch },
          { label: "Organisation", href: "/organisation", icon: Building2 },
        ],
      },
    ],
  },
  {
    id: "agent-studio",
    label: "Agent Studio",
    href: "/agent-studio",
    matchPrefixes: ["/agent"],
    icon: Bot,
    groups: [
      {
        label: "Authoring",
        items: [
          { label: "Voice Compiler", href: "/agent-studio", icon: Mic, accent: true },
          { label: "Workflow DAG", href: "/agent-studio#designer", icon: GitBranch },
        ],
      },
      {
        label: "Verification",
        items: [
          { label: "Replay Sandbox", href: "/agent-studio#simulation", icon: Zap },
          { label: "15-Agent Traces", href: "/agent-studio#traces", icon: Activity },
        ],
      },
    ],
  },
  {
    id: "integrations",
    label: "Integrations",
    href: "/integrations",
    matchPrefixes: ["/ops/connections"],
    icon: PlugZap,
    groups: [
      {
        label: "Edge",
        items: [
          { label: "Connect source", href: "/?view=connect", icon: PlugZap },
          { label: "Gateway Fleet", href: "/integrations#gateways", icon: Cpu, accent: true },
          { label: "Offline WAL Buffer", href: "/integrations#buffer", icon: Layers },
        ],
      },
      {
        label: "Protocols",
        items: [
          { label: "10-Protocol Hub", href: "/integrations#connectors", icon: PlugZap },
          { label: "Signal Mapping", href: "/integrations#signals", icon: GitBranch },
        ],
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    href: "/operations",
    matchPrefixes: ["/incidents", "/handover", "/ops"],
    icon: Wrench,
    groups: [
      {
        label: "Command",
        items: [
          { label: "Incidents", href: "/operations", icon: Wrench, accent: true },
          { label: "Incident desk", href: "/incidents", icon: Bell },
          { label: "Shift handover", href: "/handover", icon: ClipboardList },
          { label: "Spoken Handover", href: "/operations#handover", icon: AudioLines },
        ],
      },
      {
        label: "Escalation",
        items: [
          { label: "Spare Readiness", href: "/inventory", icon: Package },
          { label: "Impact Analysis", href: "/intelligence#blast-radius", icon: Radar },
        ],
      },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    href: "/inventory",
    icon: Package,
    groups: [
      {
        label: "Materials",
        items: [
          { label: "Spare Parts Stock", href: "/inventory", icon: Package, accent: true },
          { label: "SAP OData Sync", href: "/integrations#connectors", icon: RefreshCw },
        ],
      },
      {
        label: "Links",
        items: [
          { label: "Asset Mapping", href: "/factory#graph", icon: GitBranch },
          { label: "Open Incidents", href: "/operations", icon: Wrench },
        ],
      },
    ],
  },
  {
    id: "intelligence",
    label: "Intelligence",
    href: "/intelligence",
    icon: Sparkles,
    groups: [
      {
        label: "Predictive",
        items: [
          { label: "Fleet RUL Ranks", href: "/intelligence", icon: Gauge, accent: true },
          { label: "Drift Workbench", href: "/intelligence#drift", icon: Activity },
        ],
      },
      {
        label: "Simulation",
        items: [
          { label: "What-If Blast Radius", href: "/intelligence#blast-radius", icon: Radar },
          { label: "Industry Adaptation", href: "/intelligence#adapt", icon: Bot },
        ],
      },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    href: "/administration",
    icon: ShieldCheck,
    groups: [
      {
        label: "Access",
        items: [
          { label: "Role Matrix", href: "/administration#roles", icon: ShieldCheck, accent: true },
          { label: "Approval Policies", href: "/administration#policies", icon: Layers },
        ],
      },
      {
        label: "Assurance",
        items: [
          { label: "Safety Invariants", href: "/administration#invariants", icon: Cpu },
          { label: "Audit Trail", href: "/administration#audit", icon: BookOpen },
        ],
      },
    ],
  },
];

function isTabActive(pathname: string, tab: RibbonTab): boolean {
  if (tab.href === "/") return pathname === "/" || pathname === "/overview";
  if (pathname === tab.href || pathname.startsWith(`${tab.href}/`)) return true;
  if (tab.matchPrefixes) {
    return tab.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return false;
}

// Keep every module in the command palette. The ribbon groups related pages.
function moduleTab(id:string) {
  return ENTERPRISE_TABS.find(t=>t.id===id)!;
}
function groupTab(id:string,label:string,ids:string[]):RibbonTab {
  const base=moduleTab(id);
  const modules=ids.map(moduleTab);
  return {...base,label,
    matchPrefixes:modules.flatMap(t=>[t.href,...(t.matchPrefixes||[])]),
    groups:modules.flatMap(t=>t.groups)};
}
const ribbonTabs:RibbonTab[]=[
  {...moduleTab("home"),groups:[
    moduleTab("home").groups[0],
    {label:"Explore",items:[
      {label:"Overview",href:"/overview",icon:Activity},
      {label:"3D factory",href:"/factory",icon:Factory},
      {label:"Intelligence",href:"/intelligence",icon:Radar},
    ]},
    {label:"Create",items:[
      {label:"Connect source",href:"/?view=connect",icon:PlugZap},
      {label:"Voice command",href:"/overview#quick-voice-input",icon:Mic},
    ]},
  ]},
  {...moduleTab("organisation"),label:"Workspace",groups:[
    ...moduleTab("organisation").groups,
    {label:"Team",items:[{label:"Add member",href:"/?view=members",icon:Building2}]},
  ]},
  {...groupTab("factory","Digital twins",["factory","machine-twin","experience-twin","process-twin"]),
    groups:[
      {label:"Live views",items:[
        {label:"Live signals",href:"/",icon:Activity},
        {label:"3D factory",href:"/factory",icon:Box},
        {label:"Knowledge graph",href:"/factory#graph",icon:GitBranch},
      ]},
      {label:"Twins",items:["machine-twin","experience-twin","process-twin"].map(id=>{
        const {label,icon,href}=moduleTab(id);
        return {label,icon,href};
      })},
    ]},
  {...moduleTab("agent-studio"),groups:[{label:"Automation",items:[
    {label:"Rules",href:"/?view=rules",icon:GitBranch},
    {label:"New rule",href:"/?view=draft",icon:Zap}
  ]},...moduleTab("agent-studio").groups]},
  {...groupTab("operations","Operations",["operations","inventory"]),groups:[
    ...moduleTab("operations").groups,
    {label:"Resources",items:[{label:"Plant operations",href:"/ops",icon:Factory},{label:"Inventory",href:"/inventory",icon:Package},
      {label:"Shifts",href:"/process-twin",icon:CalendarClock}]},
  ]},
  moduleTab("integrations"), moduleTab("intelligence"), moduleTab("administration")
];

function RibbonContents({tab}:{tab:RibbonTab}){
  const {setCommandOpen,toggleTerminal,refreshSession}=useEnterprise();
  const router=useRouter();
  const view=useSearchParams().get("view");
  const pathname=usePathname();
  const row=React.useRef<HTMLDivElement>(null);
  React.useEffect(()=>{
    if(row.current)row.current.scrollLeft=0;
  },[tab.id]);
  function command(action:string){
    if(action==="command")setCommandOpen(true);
    if(action==="terminal")toggleTerminal();
    if(action==="refresh")void refreshSession();
    if(action==="voice")router.push("/overview#quick-voice-input");
  }
  return <div ref={row} id="kr-commands" className="kr-commands" role="toolbar" aria-label={tab.label+" commands"}>
    {tab.groups.map(group=><div key={group.label} role="group" aria-label={group.label}>
      <div>
        {group.items.map(item=>{
          const content=<><item.icon size={18} strokeWidth={1.7}/><span>{item.label}</span></>;
          return item.href?.includes("#") ? <a key={item.label} href={item.href}>{content}</a> :
            item.href ? <Link key={item.label} href={item.href} prefetch={false}
            aria-current={item.href===(pathname+(view?"?view="+view:""))?"page":undefined}>{content}</Link> :
            <button key={item.label} onClick={()=>command(item.action||"")}>{content}</button>;
        })}
      </div>
      <small>{group.label}</small>
    </div>)}
  </div>;
}

export function EnterpriseRibbon() {
  const path=usePathname();
  const router=useRouter();
  const {theme,toggleTheme,orgs,orgId,selectOrg,session,devRole,setDevRole,
    setCommandOpen,language,setLanguage,ribbonCollapsed,toggleRibbon,toggleTerminal}=useEnterprise();
  const active=ribbonTabs.find(t=>isTabActive(path,t))||ribbonTabs[0];
  const sub=ENTERPRISE_TABS.find(t=>isTabActive(path,t));
  const current=sub&&sub.id!==active.id?{...active,groups:[
    ...active.groups.slice(0,2),
    ...sub.groups
  ]}:active;
  const tabs=React.useRef<HTMLElement>(null);
  const [edges,setEdges]=React.useState({left:false,right:false});
  function measure(){
    const el=tabs.current;
    if(el)setEdges({left:el.scrollLeft>1,right:el.scrollWidth-el.clientWidth-el.scrollLeft>1});
  }
  React.useEffect(()=>{
    const el=tabs.current;
    if(!el)return;
    const listener=new ResizeObserver(measure);
    listener.observe(el);
    const current=el.querySelector<HTMLElement>("[aria-current=page]");
    if(current){
      const gap=current.getBoundingClientRect().left-el.getBoundingClientRect().left;
      if(gap<0||gap+current.offsetWidth>el.clientWidth)el.scrollLeft+=gap-20;
    }
    measure();
    return ()=>listener.disconnect();
  },[active.id]);
  return <header className="kr-header">
    <div className="kr-bar">
      <Link href="/" className="kr-brand">
        <svg viewBox="0 0 32 32" width="27" height="27" fill="currentColor" aria-hidden="true">
          <path d="M3 3h6v26H3zM11 15 21 3h8L18 16l11 13h-8L11 17z"/>
        </svg>Kriyant
      </Link>
      {!!orgs.length && <select aria-label="Workspace" value={orgId} onChange={e => {
        if(e.target.value === "new") router.push("/?view=new");
        else { selectOrg(e.target.value); router.push("/"); }
      }}>
        {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        <option value="new">+ New workspace</option>
      </select>}
      <div className="kr-tools">
        {session?.mode === "local_dev" && <select aria-label="Local role" value={devRole}
          onChange={e => setDevRole(e.target.value as DevRoleId)}>
          {DEV_ROLES.map(r => <option key={r.id} value={r.id}>Local · {r.label}</option>)}
        </select>}
        <select aria-label="Voice language" value={language} onChange={e => setLanguage(e.target.value as LanguageCode)}>
          {SUPPORTED_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.native}</option>)}
        </select>
        <button aria-label="Search commands" title="Search (Ctrl+K)" onClick={() => setCommandOpen(true)}><Search size={17}/></button>
        <button aria-label="Open terminal" title="Terminal" onClick={toggleTerminal}><Terminal size={17}/></button>
        <AccountMenu/>
        <button aria-label="Change theme" title="Change theme" onClick={toggleTheme}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</button>
      </div>
    </div>
    <div className="kr-tabbar">
      {edges.left&&<button aria-label="Previous tabs" onClick={()=>tabs.current?.scrollBy({left:-320,behavior:"smooth"})}><ChevronLeft size={15}/></button>}
      <nav aria-label="Main modules" ref={tabs} onScroll={measure}>
        {ribbonTabs.map(t=><Link key={t.id} href={t.href} prefetch={false} aria-current={active.id===t.id?"page":undefined}
          onClick={()=>{if(ribbonCollapsed)toggleRibbon();}}>
          <t.icon size={15} strokeWidth={1.7}/>{t.label}
        </Link>)}
      </nav>
      {edges.right&&<button aria-label="Next tabs" onClick={()=>tabs.current?.scrollBy({left:320,behavior:"smooth"})}><ChevronRight size={15}/></button>}
      <button aria-label={ribbonCollapsed?"Expand ribbon":"Collapse ribbon"} aria-expanded={!ribbonCollapsed} aria-controls="kr-commands" onClick={toggleRibbon}>
        {ribbonCollapsed?<ChevronDown size={15}/>:<ChevronUp size={15}/>}
      </button>
    </div>
    {!ribbonCollapsed && <React.Suspense><RibbonContents tab={current}/></React.Suspense>}
  </header>;
}
