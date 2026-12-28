import KriyantWorkspace from "@/components/KriyantWorkspace";
import { WorkspaceSurfaceSlot } from "@/components/spatial/WorkspaceSurfaceSlot";

export default function Page() {
  return (
    <WorkspaceSurfaceSlot
      surface="process"
      title="Studio Process Workspace"
      subtitle="Original Studio /api process view preserved as a first-class path (distinct from Enterprise /process-twin)."
    >
      <KriyantWorkspace view="process" />
    </WorkspaceSurfaceSlot>
  );
}
