/** Live quarter-turns only. A missing or other value stays Unknown; journal text is not converted. */
export function facingLabel(angle: number | null | undefined): "Upright" | "Reversed" | "Sideways" | "Unknown" {
  if (angle === 0) return "Upright";
  if (angle === 180) return "Reversed";
  if (angle === 90 || angle === 270) return "Sideways";
  return "Unknown";
}
