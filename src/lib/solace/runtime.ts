export type Surface = "none" | "compact" | "page";

export type ReplyEffect = "speak" | "resume" | "silent" | "ignore";

export type SendTicket = { op: number; generation: number; accountId: string | null; conversationKey: string };

/**
 * One account-bound conversation. Presentation changes do not create a second thread,
 * and opening a presentation never starts the microphone.
 */
export class ConversationRuntime {
  accountId: string | null = null;
  draft = "";
  surface: Surface = "none";
  op = 0;
  revision = 0;
  busy = false;
  hearing = false;
  suspended = false;
  handsFree = false;
  speakReplies = true;
  unread = false;
  micStarts = 0;
  speechStarts = 0;
  private drafts = new Map<string, string>();
  private spoken = new Set<string>();
  private settled = new Set<number>();

  setHandsFree(on: boolean) {
    this.handsFree = on;
  }

  setSpeakReplies(on: boolean) {
    this.speakReplies = on;
  }

  setAccount(id: string | null) {
    if (id === this.accountId) return false;
    const previous = this.accountId;
    if (previous) this.drafts.set(previous, this.draft);
    if (!id) this.draft = "";
    else if (previous) this.draft = this.drafts.get(id) ?? "";
    this.accountId = id;
    this.invalidate();
    return true;
  }

  setDraft(text: string) {
    this.draft = text;
    if (this.accountId) this.drafts.set(this.accountId, text);
  }

  private voiceGrant: { id: number; active: boolean } | null = null;

  /** Opening or reopening a presentation does not start listening or send a message. */
  presentationOpened(): "none" {
    return "none";
  }

  /** An explicit Speak opens the only grant that can outlive the panel. */
  grantVoice(id: number) {
    this.voiceGrant = { id, active: true };
    this.suspended = false;
  }

  endVoice() {
    if (this.voiceGrant) this.voiceGrant = { ...this.voiceGrant, active: false };
    this.suspended = true;
    this.hearing = false;
  }

  voiceOpen() {
    return this.voiceGrant?.active === true;
  }

  /** Switching compact, page, or closed never discards the thread and never starts listening. */
  setSurface(next: Surface, holdVoice = false): { voice: "stop" | "keep"; discarded: false; mic: "none" } {
    const prev = this.surface;
    this.surface = next;
    const keepTalking = this.handsFree && this.voiceOpen() && (holdVoice || this.hearing || this.busy);
    if (next === "none") {
      if (prev !== "none" && !keepTalking) {
        this.suspended = true;
        this.hearing = false;
        return { voice: "stop", discarded: false, mic: "none" };
      }
      if (keepTalking) {
        this.suspended = false;
        return { voice: "keep", discarded: false, mic: "none" };
      }
      return { voice: "keep", discarded: false, mic: "none" };
    }
    this.unread = false;
    return { voice: "keep", discarded: false, mic: "none" };
  }

  requestMic(can: boolean): "started" | "denied" {
    if (!can || this.hearing || this.busy) return "denied";
    if (this.surface === "none" && !this.handsFree) return "denied";
    this.grantVoice(this.micStarts + 1);
    this.suspended = false;
    this.hearing = true;
    this.micStarts += 1;
    return "started";
  }

  noteMic(open: boolean) {
    this.hearing = open;
  }

  retarget() {
    this.invalidate();
  }

  invalidate() {
    this.op += 1;
    this.revision += 1;
    this.busy = false;
    this.hearing = false;
    this.suspended = true;
    this.endVoice();
  }

  beginSend(note: string, allowed: boolean, generation: number, conversationKey: string, keepDraft = false): SendTicket | null {
    const text = note.trim();
    if (!text || this.busy || !allowed) return null;
    this.busy = true;
    this.op += 1;
    this.hearing = false;
    if (!keepDraft) this.setDraft("");
    return { op: this.op, generation, accountId: this.accountId, conversationKey };
  }

  finishSend(input: {
    ticket: SendTicket;
    liveGeneration: number;
    allowed: boolean;
    accountId: string | null;
    conversationKey: string;
    ok: boolean;
  }): "commit" | "stale" | "duplicate" | "failed" {
    const current = input.ticket.op === this.op && input.ticket.generation === input.liveGeneration && input.allowed && input.ticket.accountId === input.accountId && input.ticket.conversationKey === input.conversationKey;
    if (!current) {
      if (input.ticket.op === this.op) this.busy = false;
      return "stale";
    }
    if (this.settled.has(input.ticket.op)) return "duplicate";
    this.busy = false;
    if (!input.ok) return "failed";
    this.settled.add(input.ticket.op);
    return "commit";
  }

  observeReply(id: string): ReplyEffect {
    if (this.spoken.has(id)) return "ignore";
    this.spoken.add(id);
    if (this.surface === "none" && (!this.voiceOpen() || this.suspended || !this.handsFree)) {
      this.unread = true;
      return "silent";
    }
    if (this.speakReplies) {
      this.speechStarts += 1;
      return "speak";
    }
    if (this.handsFree && !this.suspended) return "resume";
    return "ignore";
  }

  allowResume(token: number, liveToken: number) {
    const present = this.surface !== "none" || (this.handsFree && this.voiceOpen() && !this.suspended);
    return this.voiceOpen() && this.handsFree && !this.suspended && present && token === liveToken && !this.busy && !this.hearing;
  }

  seedSpoken(id: string) {
    if (id) this.spoken.add(id);
  }

  markRead() {
    this.unread = false;
  }
}

export function withoutTailTurn<T extends { id: string }>(messages: T[], id: string): T[] {
  if (messages[messages.length - 1]?.id !== id) return messages;
  return messages.slice(0, -1);
}
