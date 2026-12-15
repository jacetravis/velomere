"use client";

import type { Card } from "@/lib/cards/types";
import { cardPortrait } from "@/lib/cards/portrait";
import { placeLoadedImage } from "@/lib/cards/fit";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type CSSProperties } from "react";

type Size = "sm" | "md" | "lg";

const SIZE: Record<Size, string> = {
  sm: "w-16",
  md: "w-28",
  lg: "max-w-[78vw]",
};

/** A deck fit the reader saved. The default placement is not one, so the card can still be fitted to the deck shape. */
export function savedArtFrame(card: {
  imageScale?: number;
  imageScaleX?: number | null;
  imageX?: number;
  imageY?: number;
} | null | undefined): { scale: number; scaleX?: number | null; x: number; y: number } | null {
  if (!card) return null;
  const scale = card.imageScale ?? 100;
  const x = card.imageX ?? 0;
  const y = card.imageY ?? 0;
  const scaleX = card.imageScaleX;
  const custom = scale !== 100 || x !== 0 || y !== 0 || (scaleX != null && scaleX !== scale);
  if (!custom) return null;
  return { scale, scaleX, x, y };
}

export function placedArtStyle(scale = 100, x = 0, y = 0, scaleX?: number | null): CSSProperties {
  const sy = Number.isFinite(scale) ? scale : 100;
  const sx = scaleX == null || Number.isNaN(scaleX) ? sy : scaleX;
  const s = Math.min(sx, sy) / 100;
  return { transform: `translate(${x}%, ${y}%) scale(${s})`, transformOrigin: "center center" };
}

export function VelomereBorder({
  src,
  className,
}: {
  src?: string | null;
  suit?: string | null;
  className?: string;
}) {
  if (!src) return null;
  const stock = {
    backgroundImage: "url(/card-stock.png)",
    backgroundRepeat: "repeat",
  } as const;
  return (
    <>
      <div
        aria-hidden
        className={cn("pointer-events-none absolute inset-0 z-[1]", className)}
        style={{
          ...stock,
          backgroundSize: "900px 900px",
          mixBlendMode: "soft-light",
          opacity: 0.22,
        }}
      />
    </>
  );
}

export function cardImageSrc(url: string) {
  if (url.startsWith("/cards/owned/") && !url.includes("?")) return `${url}?v=1`;
  return url;
}

function CardPortrait({
  card,
}: {
  card: Pick<Card, "name" | "suit" | "rank">;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    setSrc(cardPortrait(card));
  }, [card.name, card.suit, card.rank]);
  if (!src) return <div className="h-full w-full bg-[#f7f3ea]" />;
  return <img src={src} alt="" draggable={false} className="h-full w-full object-cover" />;
}

export function TarotCardFace({
  card,
  orientation = "upright",
  className,
}: {
  card: Pick<Card, "name" | "suit" | "rank" | "imageUrl" | "keywords">;
  orientation?: "upright" | "reversed";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col bg-[#f7f3ea] text-[#1c1915]",
        orientation === "reversed" && "rotate-180",
        className,
      )}
    >
      {card.imageUrl ? (
        <div className="m-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm border border-ink/15">
          <div className="relative min-h-0 flex-1">
            <img src={cardImageSrc(card.imageUrl)} alt={`${card.name}. Encounter drawing. The written meaning is separate from the picture.`} draggable={false} className="h-full w-full object-contain" />
            <VelomereBorder src={card.imageUrl} suit={card.suit} />
          </div>
        </div>
      ) : (
        <CardPortrait card={card} />
      )}
    </div>
  );
}

export function TarotCardBack({
  src = "/card-back.jpg",
  style,
}: {
  src?: string;
  style?: CSSProperties;
}) {
  return (
    <img loading="eager"
      src={src}
      alt="Dendrite, the shared card back. Two separate influences, an open interval, and an unfinished return. It does not show which card is face down, and it does not tell upright from reversed."
      style={style}
      className="outline outline-1 -outline-offset-1 outline-fg/10"
    />
  );
}

export function MiniCard({
  card,
  orientation = "upright",
  size = "sm",
  className,
}: {
  card: Pick<Card, "name" | "suit" | "rank" | "imageUrl" | "keywords">;
  orientation?: "upright" | "reversed";
  size?: Size;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "card-scene overflow-hidden rounded-md shadow-card",
        SIZE[size],
        className,
      )}
    >
      {card.imageUrl ? (
        <>
          <img loading="eager"
            src={cardImageSrc(card.imageUrl)}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
          <VelomereBorder src={card.imageUrl} suit={card.suit} />
        </>
      ) : (
        <div className="absolute inset-0">
          <TarotCardFace card={card} orientation={orientation} />
        </div>
      )}
    </div>
  );
}

export function PhysicalCard({
  size = "lg",
  flipped = false,
  card,
  orientation = "upright",
  shuffling = false,
  art = false,
  frame,
  fitAspect,
  className,
  style,
  backSrc,
  backStyle,
  onArtRatio,
}: {
  size?: Size;
  flipped?: boolean;
  card?: Pick<Card, "name" | "suit" | "rank" | "imageUrl" | "keywords"> | null;
  orientation?: "upright" | "reversed";
  shuffling?: boolean;
  art?: boolean;
  frame?: { scale?: number; scaleX?: number | null; x?: number; y?: number; radius?: number };
  /** Deck frame to fill. A saved placement is kept only when it already crops at least this far. */
  fitAspect?: number | null;
  className?: string;
  style?: CSSProperties;
  backSrc?: string;
  backStyle?: CSSProperties;
  onArtRatio?: (ratio: number) => void;
}) {
  const full = art && !!card?.imageUrl;
  const radius = frame?.radius;
  const imageRef = useRef<HTMLImageElement>(null);
  const [fitted, setFitted] = useState<{ scale: number; x: number; y: number } | null>(null);
  const measure = (image: HTMLImageElement) => {
    if (!fitAspect || fitAspect <= 0) return;
    if (image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
    onArtRatio?.(image.naturalWidth / image.naturalHeight);
    const placed = placeLoadedImage(image, fitAspect, true);
    if (!placed) return;
    const saved = frame?.scale;
    if (saved != null && placed.imageScale <= saved + 1) {
      setFitted((prev) => (prev == null ? prev : null));
      return;
    }
    setFitted((prev) =>
      prev && prev.scale === placed.imageScale && prev.x === placed.imageX && prev.y === placed.imageY
        ? prev
        : { scale: placed.imageScale, x: placed.imageX, y: placed.imageY },
    );
  };
  useEffect(() => {
    if (!fitAspect || fitAspect <= 0) {
      setFitted(null);
      return;
    }
    const image = imageRef.current;
    if (image?.complete) measure(image);
    else setFitted(null);
  }, [card?.imageUrl, fitAspect, frame?.scale]);
  const tight = fitted != null;
  const scale = tight ? fitted.scale : frame?.scale ?? 100;
  const panX = tight ? fitted.x : frame?.x ?? 0;
  const panY = tight ? fitted.y : frame?.y ?? 0;
  const pending = !tight && (frame?.scale == null) && !!fitAspect && fitAspect > 0;
  const faceRadius =
    radius == null
      ? undefined
      : { borderRadius: radius, clipPath: `inset(0 round ${radius}px)` };
  return (
    <div className={cn("card-scene shadow-card", SIZE[size], className)} style={style}>
      <div
        className={cn(
          "card-flip",
          flipped && "is-flipped",
          shuffling && "shuffle-leaf",
        )}
      >
        <div className="card-face card-face-back" style={faceRadius}>
          <TarotCardBack src={backSrc} style={backStyle} />
        </div>
        <div className="card-face card-face-front" style={{ ...faceRadius, ...(full ? { background: "transparent" } : null) }}>
          {full && card ? (
            <div
              className="relative h-full w-full overflow-hidden bg-[#f7f3ea]"
              style={{ borderRadius: frame?.radius ?? undefined }}
            >
              <img loading="eager"
                ref={imageRef}
                src={cardImageSrc(card.imageUrl ?? "")}
                alt=""
                draggable={false}
                className={cn("h-full w-full", pending ? "object-cover" : "object-contain")}
                style={(() => {
                  const art = placedArtStyle(scale, panX, panY, tight ? null : frame?.scaleX);
                  if (orientation !== "reversed") return art;
                  return { ...art, transform: [art.transform, "rotate(180deg)"].filter(Boolean).join(" ") };
                })()}
                onLoad={(event) => measure(event.currentTarget)}
              />
              <VelomereBorder src={card.imageUrl} suit={card.suit} className={orientation === "reversed" ? "rotate-180" : undefined} />
            </div>
          ) : card ? (
            <TarotCardFace card={card} orientation={orientation} />
          ) : (
            <TarotCardBack />
          )}
        </div>
      </div>
    </div>
  );
}
