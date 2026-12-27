"use client";

import { useParams } from "next/navigation";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { PipelineEditor } from "@/components/ops/PipelineEditor";

export default function PipelineEditorPage() {
  const params = useParams<{ id: string }>();
  const pipelineId = decodeURIComponent(params.id || "");
  return (
    <OpsChrome
      title="Pipeline editor"
      lede="Edit a draft, replay it on a virtual clock, and ask a different supervisor to approve it. Advisory steps do not run."
    >
      <PipelineEditor pipelineId={pipelineId} />
    </OpsChrome>
  );
}
