"use client";

import { Suspense } from "react";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { PlantBoard } from "@/components/ops/PlantBoard";

export default function MachinesPage() {
  return (
    <OpsChrome title="Machines" lede="The same line, health filter, and selection as the plant graph, as a list.">
      <Suspense fallback={<p>Loading machines.</p>}>
        <PlantBoard mode="list" />
      </Suspense>
    </OpsChrome>
  );
}