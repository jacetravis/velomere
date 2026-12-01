"use client";

import { ExternalLink } from "@/components/external-link";
import { externalUrl } from "@/lib/links";

function pieces(text: string) {
  const parts: { text: string; href?: string }[] = [];
  const link = /(?:https?:\/\/|www\.|(?:m\.)?youtube\.com\/|youtu\.be\/)[^\s<>"']+/gi;
  let cursor = 0;
  for (const match of text.matchAll(link)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const trimmed = raw.replace(/[),.;:!?]+$/g, "");
    const href = externalUrl(trimmed);
    if (!href) continue;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    parts.push({ text: trimmed, href });
    const rest = raw.slice(trimmed.length);
    if (rest) parts.push({ text: rest });
    cursor = start + raw.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

function Line({ text }: { text: string }) {
  return pieces(text).map((part, index) =>
    part.href ? (
      <ExternalLink key={index} href={part.href}>
        {part.text}
      </ExternalLink>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  );
}

export function MeaningText({ text, className = "" }: { text: string; className?: string }) {
  const lines = text.replace(/\\n/g, "\n").split("\n");
  return (
    <div className={className}>
      {lines.map((line, index) => {
        const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
        if (bullet) {
          return (
            <p key={index} className="pl-4">
              <span className="mr-2 text-subtle" aria-hidden>
                •
              </span>
              <Line text={bullet[1] ?? ""} />
            </p>
          );
        }
        if (!line.trim()) return <div key={index} className="h-2" />;
        return (
          <p key={index}>
            <Line text={line} />
          </p>
        );
      })}
    </div>
  );
}
