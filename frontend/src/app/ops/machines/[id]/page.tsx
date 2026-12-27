"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { MachineDesk } from "@/components/ops/MachineDesk";
import { OpsChrome } from "@/components/ops/OpsChrome";

export default function MachineDetailPage() {
  const params = useParams<{ id: string }>();
  const assetId = decodeURIComponent(params.id || "");
  return (
    <OpsChrome title="Machine" lede="Readings, the selected window, and the pipeline behind this asset. The drawing is illustrative.">
      <Suspense fallback={<p>Loading the machine.</p>}>
        <MachineDesk assetId={assetId} />
      </Suspense>
    </OpsChrome>
  );
}
