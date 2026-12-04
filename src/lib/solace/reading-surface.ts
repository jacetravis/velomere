import { readingContextEnabled, readingPermissionRevision } from "@/lib/solace/capabilities";
import { resetObservationMemory } from "@/lib/solace/observations";
import { projectReading, snapshotFromFaces, type ReadingPermissions, type ReadingScope, type SpreadFace } from "@/lib/solace/reading-context";

let spread = "";
let question = "";
let faces: SpreadFace[] = [];
let readingId = "table";
let revision = 0;
let boundAccount: string | null = null;

function notifyFaces() {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof Event === "undefined") return;
  try {
    window.dispatchEvent(new Event("solace-faces"));
  } catch {
    // The table still published. A missing event target must not break the reading.
  }
}

function signature(face: SpreadFace) {
  return [
    face.cardKey,
    face.deckKey,
    face.deckName ?? "",
    face.name,
    face.orientation,
    face.position,
    String(face.revealSequence),
    face.suit ?? "",
    face.keywords ?? "",
    face.meaning ?? "",
  ].join("\u001f");
}

function kept(input: SpreadFace[]) {
  return input.filter((face) => face.visible !== false && face.committed !== false && face.cardKey && face.name);
}

export function publishFaceUpReading(input: { spread: string; question?: string; faces: SpreadFace[]; readingId?: string; omitted?: number }) {
  const next = kept(input.faces);
  const nextSpread = input.spread;
  const nextQuestion = input.question ?? "";
  const nextId = input.readingId || readingId;
  const sameFaces = next.length === faces.length && next.every((face, index) => signature(face) === signature(faces[index]!));
  const same = sameFaces && nextSpread === spread && nextQuestion === question && nextId === readingId;
  if (nextId !== readingId) {
    readingId = nextId;
    revision += 1;
  } else if (!same) {
    revision += 1;
  }
  spread = nextSpread;
  question = nextQuestion;
  faces = next;
  notifyFaces();
}

export function clearFaceUpReading() {
  resetObservationMemory();
  if (!faces.length && !question && !spread && readingId === "table") {
    notifyFaces();
    return;
  }
  faces = [];
  question = "";
  spread = "";
  readingId = "table";
  revision += 1;
  notifyFaces();
}

/** A different account cannot keep the previous reader's faces. */
export function bindReadingAccount(accountId: string | null) {
  if (boundAccount === accountId) return;
  boundAccount = accountId;
  clearFaceUpReading();
}

export function faceUpSnapshot(scope: Omit<ReadingScope, "readingId" | "readingRevision" | "permissionRevision"> & { permissionRevision?: number }) {
  return snapshotFromFaces({
    scope: {
      ...scope,
      readingId,
      readingRevision: revision,
      permissionRevision: scope.permissionRevision ?? readingPermissionRevision(),
    },
    spread,
    question,
    faces,
  });
}

export function faceUpRevision() {
  return { readingId, revision, permissionRevision: readingPermissionRevision(), count: faces.length };
}

export function peekFaceUp() {
  return {
    readingId,
    revision,
    spread,
    faces: faces.map((face) => ({ ...face })),
  };
}

/** The body that may leave the device. Unshared question and notes are not copied in. */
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
  });
  const projected = projectReading(snapshot, snapshot.scope, permissions);
  if (!projected || projected.revealed.length === 0) return null;
  const sealed = {
    scope: snapshot.scope,
    spread: projected.spread,
    ...(projected.omitted > 0 ? { omitted: projected.omitted } : {}),
    revealed: projected.revealed.map((card) => ({
      committed: true as const,
      visible: true as const,
      cardKey: card.cardKey,
      deckKey: card.deckKey,
      ...(card.deckName ? { deckName: card.deckName } : {}),
      name: card.name,
      orientation: card.orientation,
      position: card.position,
      revealSequence: card.revealSequence ?? undefined,
      ...(card.suit ? { suit: card.suit } : {}),
      ...(card.keywords ? { keywords: card.keywords } : {}),
      ...(card.meaning ? { meaning: card.meaning } : {}),
    })),
  };
  return { snapshot: sealed, scope: snapshot.scope, permissions };
}
