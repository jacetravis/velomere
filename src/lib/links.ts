const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

function videoId(value: string) {
  return /^[A-Za-z0-9_-]{11}$/.test(value);
}

export function youtubeId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return videoId(id) ? id : null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "watch") {
    const id = url.searchParams.get("v") ?? "";
    return videoId(id) ? id : null;
  }
  if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live" || parts[0] === "v") && parts[1]) {
    const id = parts[1];
    return videoId(id) ? id : null;
  }
  return null;
}

export function cleanYoutube(value: string): string | null {
  const id = youtubeId(value);
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

export function cleanWebsite(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname || (!url.hostname.includes(".") && url.hostname !== "localhost")) return null;
  return url.toString();
}

function learnYoutube(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;
  const id = youtubeId(value);
  const list = url.searchParams.get("list") ?? "";
  const index = url.searchParams.get("index") ?? "";
  const stamp = url.searchParams.get("t") || url.searchParams.get("start") || "";
  const safeList = /^[A-Za-z0-9_-]+$/.test(list) ? list : "";
  const safeIndex = /^\d+$/.test(index) ? index : "";
  const safeStamp = /^[\dhmst]+$/i.test(stamp) ? stamp : "";
  if (!id && safeList) {
    const playlist = new URL("https://www.youtube.com/playlist");
    playlist.searchParams.set("list", safeList);
    return playlist.toString();
  }
  if (!id) return null;
  const next = new URL("https://www.youtube.com/watch");
  next.searchParams.set("v", id);
  if (safeList) next.searchParams.set("list", safeList);
  if (safeIndex) next.searchParams.set("index", safeIndex);
  if (safeStamp) next.searchParams.set("t", safeStamp);
  if (/^#[\w=&%-]+$/.test(url.hash)) next.hash = url.hash;
  return next.toString();
}

export function cleanLearnUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  return learnYoutube(trimmed) ?? cleanWebsite(trimmed);
}

export function externalUrl(value: string): string | null {
  const trimmed = value.trim().replace(/[),.;:!?]+$/g, "");
  if (!trimmed || trimmed.length > 2000) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:www\.|(?:m\.)?youtube\.com\/|youtu\.be\/)/i.test(trimmed)
      ? `https://${trimmed}`
      : "";
  if (!withProtocol) return null;
  return cleanWebsite(withProtocol);
}

export function readLinks(
  website: string,
  video: string,
): { ok: true; websiteUrl?: string; videoUrl?: string } | { ok: false; message: string } {
  const siteRaw = website.trim();
  const videoRaw = video.trim();
  if (siteRaw && !cleanWebsite(siteRaw)) {
    return { ok: false, message: "Use a full website link, starting with http:// or https://." };
  }
  if (videoRaw && !cleanYoutube(videoRaw)) {
    return { ok: false, message: "Use a YouTube link. Other video sites aren’t played here." };
  }
  const websiteUrl = siteRaw ? cleanWebsite(siteRaw) ?? undefined : undefined;
  const videoUrl = videoRaw ? cleanYoutube(videoRaw) ?? undefined : undefined;
  return { ok: true, websiteUrl, videoUrl };
}
