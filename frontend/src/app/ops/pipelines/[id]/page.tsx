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
      lede="Edit a draft of the stored proposal. Nothing on this page activates monitoring or runs a block."
    >
      <PipelineEditor pipelineId={pipelineId} />
    </OpsChrome>
  );
}
