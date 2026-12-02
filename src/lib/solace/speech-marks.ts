export type SpokenSource = "boundary" | "estimate";

export type SpokenMark = {
  seq: number;
  source: SpokenSource;
  kind: "word" | "sentence";
  word: string;
  sentence: string;
  charIndex: number;
};

export function splitSpeech(line: string, limit = 3000) {
  const text = line.trim();
  if (!text) return [];
  if (text.length <= limit) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const breaks = [window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "), window.lastIndexOf("\n")];
    const cut = Math.max(...breaks);
    const at = cut > 200 ? cut + 1 : limit;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function sentenceAround(line: string, index: number) {
  let start = 0;
  const from = Math.max(0, Math.min(index, line.length));
  for (let i = from - 1; i >= 0; i -= 1) {
    if (".!?\n".includes(line[i] ?? "")) {
      start = i + 1;
      break;
    }
  }
  let end = line.length;
  for (let i = from; i < line.length; i += 1) {
    if (".!?\n".includes(line[i] ?? "")) {
      end = i + 1;
      break;
    }
  }
  return line.slice(start, end).trim() || line.trim();
}

export function wordAt(line: string, index: number) {
  return line.slice(index).match(/^\s*(\S+)/)?.[1] ?? "";
}

/** Real boundary events replace an estimate at the same place. Later repeats stay. */
export function acceptSpokenMark(previous: SpokenMark[], mark: SpokenMark) {
  if (previous.some((item) => item.seq === mark.seq && item.source === mark.source)) return previous;
  if (mark.source === "estimate" && previous.some((item) => item.source === "boundary")) return previous;
  if (mark.source === "boundary") {
    const withoutEstimate = previous.filter((item) => !(item.source === "estimate" && item.charIndex === mark.charIndex && item.kind === mark.kind));
    return [...withoutEstimate, mark];
  }
  return [...previous, mark];
}

/** A boundary that only confirms an estimate already shown must not pulse again. */
export function announceSpokenMark(previous: SpokenMark[], mark: SpokenMark) {
  if (previous.some((item) => item.seq === mark.seq && item.source === mark.source)) return false;
  if (mark.source === "estimate" && previous.some((item) => item.source === "boundary")) return false;
  if (mark.source === "boundary" && previous.some((item) => item.source === "estimate" && item.charIndex === mark.charIndex && item.kind === mark.kind)) {
    return false;
  }
  return true;
}
