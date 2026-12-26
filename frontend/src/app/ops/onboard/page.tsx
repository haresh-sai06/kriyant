"use client";

import { ConnectionWizard } from "@/components/ops/ConnectionWizard";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";

export default function OnboardPage() {
  const { persona } = usePersona();
  return (
    <OpsChrome title="Connect source" lede="Confirm the membership site and line, then name a demo simulator. Credentials are not stored in the browser.">
      <ConnectionWizard subject={persona.subject} />
    </OpsChrome>
  );
}
