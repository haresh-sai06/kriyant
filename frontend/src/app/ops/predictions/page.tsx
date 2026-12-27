"use client";

import { Suspense } from "react";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { PredictionsBoard } from "@/components/ops/PredictionsBoard";

export default function PredictionsPage() {
  return (
    <OpsChrome title="Predictions" lede="Valid near-term advisories first. Learning and blocked targets follow. These rows are not failure probabilities.">
      <Suspense fallback={<p>Loading predictions.</p>}>
        <PredictionsBoard />
      </Suspense>
    </OpsChrome>
  );
}
