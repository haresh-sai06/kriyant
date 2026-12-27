"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { IncidentDesk } from "@/components/ops/IncidentDesk";

export default function IncidentDetailPage() {
  const params = useParams<{ id: string }>();
  return (
    <OpsChrome title="Incident detail" lede="Observed facts stay separate from model advisories and from technician findings.">
      <Suspense fallback={<p>Loading the incident.</p>}>
        <IncidentDesk id={params.id} />
      </Suspense>
    </OpsChrome>
  );
}
