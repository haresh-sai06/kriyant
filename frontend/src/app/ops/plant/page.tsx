"use client";

import { Suspense } from "react";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { PlantBoard } from "@/components/ops/PlantBoard";

export default function PlantPage() {
  return (
    <OpsChrome title="Plant" lede="Equipment relationships for the signed-in line. Computation stays on the pipeline canvas.">
      <Suspense fallback={<p>Loading the plant graph.</p>}>
        <PlantBoard mode="graph" />
      </Suspense>
    </OpsChrome>
  );
}
