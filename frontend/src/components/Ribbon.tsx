import { AccountMenu } from "./Session";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity, AudioLines, BookOpen, Boxes, ChartSpline, ChevronDown, ChevronUp,
  ClipboardList, Download, Factory, GitBranch, History, LayoutDashboard,
  ListChecks, Mic, Moon, NotebookPen, RefreshCw, Settings2, Sun, Users, Workflow,
  type LucideIcon,
} from "lucide-react";
import type { View } from "./KriyantWorkspace";

export const tabs = {
  overview: ["Home", "/", LayoutDashboard],
  agent: ["Agent studio", "/agent", AudioLines],
  machine: ["Machine twin", "/machine", Boxes],
  experience: ["Experience twin", "/experience", BookOpen],
  process: ["Process twin", "/process", Workflow],
} as const;

type Command = [string, LucideIcon, string];
const sections: Record<View, Command[]> = {
  overview: [["Snapshot", LayoutDashboard, "#snapshot"], ["History", ChartSpline, "#trend"], ["Activity", History, "#activity"]],
  agent: [["Instruction", Mic, "#instruction"], ["Agents", Users, "#roles"]],
  machine: [["Factory", Factory, "/factory"], ["Signal", Activity, "#signal"], ["Simulator", Settings2, "#simulator"], ["Jobs", ListChecks, "#jobs"]],
  experience: [["Library", BookOpen, "#library"], ["New lesson", NotebookPen, "#lesson"]],
  process: [["Incidents", ClipboardList, "#incidents"], ["Handover", Users, "#handover"]],
};
const workflow: Command[] = [
  ["Voice rule", Mic, "/agent#instruction"], ["Run simulation", GitBranch, "/machine#simulator"],
  ["Add lesson", NotebookPen, "/experience#lesson"], ["Transfer shift", Users, "/process#handover"],
];

function Group({title, commands}: {title: string; commands: Command[]}) {
  return <div className="group">
    {commands.map(([name, Icon, href]) => <Link key={name} href={href}
      onClick={() => {
        const id = href.split("#")[1];
        requestAnimationFrame(() => document.getElementById(id)?.focus({preventScroll:true}));
      }}><Icon />{name}</Link>)}
    <small>{title}</small>
  </div>;
}

export function Ribbon({view, status, refresh, exportData, plant}: {
  plant?: string;
  view: View; status: string; refresh: () => void; exportData?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const pathname = usePathname();
  const operations = pathname.startsWith("/incidents") || pathname === "/handover" || pathname.startsWith("/ops");
  const commands: Command[] = operations ? [
    ["Overview", LayoutDashboard, "/ops"], ["Plant", Factory, "/ops/plant"], ["Machines", Boxes, "/ops/machines"], ["Connections", Settings2, "/ops/connections"], ["Incidents", ClipboardList, "/incidents"],
    ["Handover", Users, "/handover"]
  ] : sections[view];
  return <div className="studio kr-secondary">
    <button className="kr-context" aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>
      {operations?"Operations":tabs[view][0]} tools {collapsed?<ChevronDown size={15}/>:<ChevronUp size={15}/>}
    </button>
    {!collapsed && <div className="ribbon">
      <Group title={operations ? "Operations" : tabs[view][0]} commands={commands}/>
      <Group title="Workflows" commands={workflow.filter(([, , path]) => view === "overview" || !path.startsWith(tabs[view][1]))}/>
      <div className="group">
        <button onClick={refresh}><RefreshCw/>Refresh</button>
        <button disabled={!exportData} onClick={exportData} title="Download readings as CSV"><Download/>Export CSV</button>
        <small>Telemetry</small>
      </div>
    </div>}
  </div>;
}
