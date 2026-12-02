export async function runConsented<T>(load: () => Promise<{ state?: string } | null>, work: () => Promise<T>): Promise<T> {
  let record: { state?: string } | null = null;
  try {
    record = await load();
  } catch {
    throw new Error("AI is turned off for this account.");
  }
  if (!record || record.state !== "enabled") throw new Error("AI is turned off for this account.");
  return work();
}

export function keepIfCurrent<T>(started: number, current: number, value: T): T | null {
  return started === current ? value : null;
}
