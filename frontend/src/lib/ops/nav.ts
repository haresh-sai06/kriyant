export type OpsNavItem = {
  href: string;
  label: string;
  /** False until the App Router page exists. Hidden, not a dead control. */
  ready: boolean;
};

export type OpsNavGroup = {
  id: string;
  label: string;
  items: OpsNavItem[];
};

/** Routes that exist in this checkout. Later phases flip ready when the page ships. */
export const OPS_NAV: OpsNavGroup[] = [
  {
    id: "monitor",
    label: "Monitor",
    items: [
      { href: "/ops", label: "Overview", ready: true },
      { href: "/ops/plant", label: "Plant", ready: true },
      { href: "/ops/machines", label: "Machines", ready: true },
      { href: "/ops/predictions", label: "Predictions", ready: true },
    ],
  },
  {
    id: "configure",
    label: "Configure",
    items: [
      { href: "/ops/connections", label: "Connections", ready: true },
      { href: "/ops/pipelines", label: "Pipelines", ready: true },
    ],
  },
  {
    id: "respond",
    label: "Respond",
    items: [
      { href: "/incidents", label: "Incidents", ready: true },
      { href: "/handover", label: "Handover", ready: true },
    ],
  },
];

export function readyNav(): OpsNavGroup[] {
  return OPS_NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.ready),
  })).filter((group) => group.items.length > 0);
}

export function crumbFor(pathname: string): { href: string; label: string }[] {
  const crumbs = [{ href: "/ops", label: "Operations" }];
  if (pathname === "/ops") return crumbs;
  if (pathname === "/incidents") {
    crumbs.push({ href: "/incidents", label: "Incidents" });
    return crumbs;
  }
  if (pathname.startsWith("/incidents/")) {
    crumbs.push({ href: "/incidents", label: "Incidents" });
    const id = decodeURIComponent(pathname.slice("/incidents/".length).split("/")[0] || "");
    crumbs.push({ href: pathname, label: id || "Incident" });
    return crumbs;
  }
  if (pathname === "/handover") {
    crumbs.push({ href: "/handover", label: "Handover" });
    return crumbs;
  }
  if (pathname === "/ops/connections" || pathname.startsWith("/ops/connections/")) {
    crumbs.push({ href: "/ops/connections", label: "Connections" });
    if (pathname !== "/ops/connections") {
      crumbs.push({ href: pathname, label: "Diagnostics" });
    }
    return crumbs;
  }
  if (pathname === "/ops/plant" || pathname.startsWith("/ops/plant/")) {
    crumbs.push({ href: "/ops/plant", label: "Plant" });
    return crumbs;
  }
  if (pathname === "/ops/machines" || pathname.startsWith("/ops/machines/")) {
    crumbs.push({ href: "/ops/machines", label: "Machines" });
    if (pathname !== "/ops/machines") {
      const id = decodeURIComponent(pathname.slice("/ops/machines/".length).split("/")[0] || "");
      crumbs.push({ href: pathname, label: id || "Machine" });
    }
    return crumbs;
  }
  if (pathname === "/ops/predictions" || pathname.startsWith("/ops/predictions/")) {
    crumbs.push({ href: "/ops/predictions", label: "Predictions" });
    return crumbs;
  }
  if (pathname === "/ops/pipelines") {
    crumbs.push({ href: "/ops/pipelines", label: "Pipelines" });
    return crumbs;
  }
  if (pathname.startsWith("/ops/pipelines/")) {
    crumbs.push({ href: "/ops/pipelines", label: "Pipelines" });
    crumbs.push({ href: pathname, label: "Editor" });
    return crumbs;
  }
  if (pathname === "/ops/onboard" || pathname.startsWith("/ops/onboard/")) {
    crumbs.push({ href: "/ops/connections", label: "Connections" });
    crumbs.push({ href: pathname, label: "Connect source" });
    return crumbs;
  }
  return crumbs;
}
