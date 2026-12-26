"use client";

import { Suspense } from "react";
import { OpsChrome } from "@/components/ops/OpsChrome";
import { IncidentQueue } from "@/components/ops/IncidentQueue";

export default function IncidentsPage() {
  return (
    <OpsChrome
      title="Incident queue"
      lede="Triage by line, machine, owner, status, and age. Acknowledgement is receipt only and does not close an incident."
    >
      <Suspense fallback={<p>Loading the queue.</p>}>
        <IncidentQueue />
      </Suspense>
    </OpsChrome>
  );
}
