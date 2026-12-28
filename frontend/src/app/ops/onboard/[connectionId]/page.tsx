"use client";

import { useParams } from "next/navigation";
import { ConnectionWizard } from "@/components/ops/ConnectionWizard";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { SpatialSurfaceGate } from "@/components/spatial/SpatialSurfaceGate";

export default function OnboardDraftPage() {
  const { persona } = usePersona();
  const params = useParams<{ connectionId: string }>();
  const connectionId = decodeURIComponent(params.connectionId || "");
  return (
    <SpatialSurfaceGate surface="ops-onboard">
      <OpsChrome title="Connect source" lede="Return to a draft with its server id. The page does not keep secrets.">
        <ConnectionWizard subject={persona.subject} connectionId={connectionId} />
      </OpsChrome>
    </SpatialSurfaceGate>
  );
}
