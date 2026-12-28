"use client";

import { OpsChrome } from "@/components/ops/OpsChrome";
import { HandoverDesk } from "@/components/ops/HandoverDesk";

export default function HandoverPage() {
  return (
    <OpsChrome
      title="Shift handover"
      lede="The frozen snapshot stays separate from the live open set. Accepting a snapshot records the incoming supervisor and does not close incidents."
    >
      <HandoverDesk />
    </OpsChrome>
  );
}
