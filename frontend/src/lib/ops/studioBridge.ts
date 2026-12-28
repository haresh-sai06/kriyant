/** Client copy for the opt-in Studio boundary. The default is off. */

export const STUDIO_BRIDGE_FLAG = "OPS_STUDIO_BRIDGE";
export const STUDIO_BRIDGE_DEFAULT = "off";
export const LIVE_STUDIO_BRIDGE_CONNECTED = false;

export function bridgeStatusLabel(mode: string): string {
  if (mode === "fixture") {
    return "Fixture import only. Live Studio bridge is not connected.";
  }
  if (mode === "refused") {
    return "Live Studio bridge is refused.";
  }
  return "Studio import is off.";
}
