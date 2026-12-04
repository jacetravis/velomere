import { readingContextEnabled } from "@/lib/solace/capabilities";
import { projectReading, snapshotFromFaces, type ReadingPermissions, type ReadingScope, type SpreadFace } from "@/lib/solace/reading-context";

let spread = "";
let question = "";
let faces: SpreadFace[] = [];
let readingId = "table";
let revision = 0;

export function publishFaceUpReading(input: { spread: string; question?: string; faces: SpreadFace[]; readingId?: string }) {
  const next = input.faces.filter((face) => face.cardKey && face.name);
  const same = next.length === faces.length && next.every((face, index) =>
    face.cardKey === faces[index]?.cardKey
    && face.orientation === faces[index]?.orientation
    && face.position === faces[index]?.position
    && face.suit === faces[index]?.suit
    && face.keywords === faces[index]?.keywords
    && face.meaning === faces[index]?.meaning
  );
  spread = input.spread;
  question = input.question ?? "";
  if (input.readingId && input.readingId !== readingId) {
    readingId = input.readingId;
    revision += 1;
    faces = next;
    return;
  }
  if (!same) revision += 1;
  faces = next;
}

export function clearFaceUpReading() {
  faces = [];
  question = "";
  revision += 1;
}

export function faceUpSnapshot(scope: Omit<ReadingScope, "readingId" | "readingRevision">) {
  return snapshotFromFaces({
    scope: { ...scope, readingId, readingRevision: revision },
    spread,
    question,
    faces,
  });
}

export function faceUpRevision() {
  return { readingId, revision, count: faces.length };
}

export function captureLiveReading(
  accountId: string,
  sessionId: string | null,
  conversationId: string,
  consentGeneration: number,
) {
  if (!sessionId || !readingContextEnabled(accountId)) return null;
  const permissions: ReadingPermissions = { ai: true, reading: true, question: false, notes: false };
  const snapshot = faceUpSnapshot({
    accountId,
    sessionId,
    consentGeneration,
    conversationId,
    permissionRevision: 1,
  });
  const projected = projectReading(snapshot, snapshot.scope, permissions);
  if (!projected || projected.revealed.length === 0) return null;
  return { snapshot, scope: snapshot.scope, permissions };
}
