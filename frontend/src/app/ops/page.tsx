"use client";

import Link from "next/link";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { EmptyState } from "@/components/ops/EmptyState";
import { ResponsiveTable } from "@/components/ops/ResponsiveTable";
import { SiteContext } from "@/components/ops/SiteContext";
import { SourceBadge } from "@/components/ops/SourceBadge";
import { StatusLabel } from "@/components/ops/StatusLabel";
import styles from "@/components/ops/ops.module.css";

export default function OperationsHome() {
  const { persona } = usePersona();
  return (
    <OpsChrome
      title="Operations"
      lede="No gateway is connected for this demo persona. Counts, the line map and pipeline state stay empty until a later phase loads them from the server."
    >
      <div className={styles.stack}>
        <section className={styles.card} aria-labelledby="ops-context-heading">
          <h2 id="ops-context-heading">Signed-in operations context</h2>
          <SiteContext persona={persona} />
          <p className={styles.note}>
            Studio account is the sign-in from the account button. Demo persona only selects a seeded role for operations requests. Changing it drops the previous site’s data.
          </p>
          <div className={styles.row}>
            <SourceBadge kind="none" />
            <StatusLabel kind="offline">Transport not monitored</StatusLabel>
            <StatusLabel kind="info">No incident severity on this page</StatusLabel>
          </div>
          <div className={styles.note}>
            Server time is not loaded. Plant zone is not set.
          </div>
        </section>
        <EmptyState
          title="No source connected"
          action={<Link className={styles.primary} href="/ops/connections">Connect gateway</Link>}
        >
          <p>
            Discovery, the line map, predictions and pipelines are not available until a connection is confirmed. This page does not invent machine readings.
          </p>
          <p>
            The existing queue is still available. <Link href="/handover">Open handover</Link> for the same demo site.
          </p>
        </EmptyState>
        <section aria-labelledby="ops-queue-heading">
          <h2 id="ops-queue-heading">Work queue</h2>
          <ResponsiveTable
            caption="Operations work queue"
            rows={[]}
            columns={[{ key: "item", header: "Item", cell: () => null }]}
            rowKey={() => "none"}
            empty={<p className={styles.note}>No prioritized work is loaded. Open incidents to see the current site queue.</p>}
          />
        </section>
      </div>
    </OpsChrome>
  );
}
