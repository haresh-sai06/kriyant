"use client";

import { OpsChrome } from "@/components/ops/OpsChrome";
import { PipelineBoard } from "@/components/ops/PipelineBoard";

export default function PipelinesPage() {
  return (
    <OpsChrome
      title="Pipelines"
      lede="Stored proposals for this line. Drafts are not activated, and no block runs from this page."
    >
      <PipelineBoard />
    </OpsChrome>
  );
}
