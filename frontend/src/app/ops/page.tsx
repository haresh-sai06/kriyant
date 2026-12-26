"use client";

import { Suspense } from "react";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { PlantBoard } from "@/components/ops/PlantBoard";
import { SiteContext } from "@/components/ops/SiteContext";
import styles from "@/components/ops/ops.module.css";

export default function OperationsHome() {
  const { persona } = usePersona();
  return (
    <OpsChrome title="Operations" lede="Items that need attention, then the line snapshot. Demo data is not a production plant.">
      <div className={styles.stack}>
        <section className={styles.card} aria-labelledby="ops-context-heading">
          <h2 id="ops-context-heading">Signed-in operations context</h2>
          <SiteContext persona={persona} />
          <p className={styles.note}>
            Studio account is the sign-in from the account button. Demo persona only selects a seeded role for operations requests. Changing it drops the previous site’s data.
          </p>
        </section>
        <Suspense fallback={<p>Loading the line snapshot.</p>}>
          <PlantBoard mode="overview" />
        </Suspense>
      </div>
    </OpsChrome>
  );
}
