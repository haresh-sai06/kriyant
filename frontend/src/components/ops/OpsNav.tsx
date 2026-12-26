"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { readyNav } from "@/lib/ops/nav";
import styles from "./ops.module.css";

function current(pathname: string, href: string): boolean {
  if (href === "/ops") return pathname === "/ops";
  if (href === "/incidents") return pathname === "/incidents" || pathname.startsWith("/incidents/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function OpsNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() || "/ops";
  const groups = readyNav();
  return (
    <ul className={styles.groups}>
      {groups.map((group) => (
        <li key={group.id}>
          <p className={styles.groupLabel} id={`ops-group-${group.id}`}>{group.label}</p>
          <ul className={styles.groupList} aria-labelledby={`ops-group-${group.id}`}>
            {group.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={styles.navLink}
                  aria-current={current(pathname, item.href) ? "page" : undefined}
                  onClick={onNavigate}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
