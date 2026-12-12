import sharp from "sharp";

const DATA_LIMIT = 400_000;

function dataUrl(bytes: Uint8Array, mime: string) {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

async function fitJpeg(bytes: Uint8Array, edge: number, quality: number) {
  let width = edge;
  let q = quality;
  let out = await sharp(bytes, { failOn: "none" }).rotate().resize({ width, height: width, fit: "inside", withoutEnlargement: true }).jpeg({ quality: q }).toBuffer();
  while (dataUrl(out, "image/jpeg").length > 280_000 && (q > 46 || width > 720)) {
    if (q > 46) q -= 8;
    else width = Math.max(720, Math.round(width * 0.82));
    out = await sharp(bytes, { failOn: "none" }).rotate().resize({ width, height: width, fit: "inside", withoutEnlargement: true }).jpeg({ quality: q }).toBuffer();
  }
  return out;
}

/** A temporary study image. The stored artwork is not changed. */
export async function prepareAnalysisImages(bytes: Uint8Array, mime: string): Promise<{ images: string[] } | { limitation: string }> {
  if (!bytes.byteLength) return { limitation: "This picture is too large to send for study." };
  const original = dataUrl(bytes, mime);
  if (original.length <= DATA_LIMIT && bytes.byteLength <= DATA_LIMIT) return { images: [original] };
  try {
    const oriented = await sharp(bytes, { failOn: "none" }).rotate().toBuffer();
    const meta = await sharp(oriented, { failOn: "none" }).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const primary = await fitJpeg(oriented, 1600, 74);
    const primaryUrl = dataUrl(primary, "image/jpeg");
    if (primaryUrl.length > DATA_LIMIT) return { limitation: "This picture is too large to send for study." };
    const images = [primaryUrl];
    if (width >= 800 && height >= 1100) {
      try {
        const crop = await sharp(oriented, { failOn: "none" })
          .extract({ left: 0, top: 0, width, height: Math.max(1, Math.round(height * 0.42)) })
          .resize({ width: 1400, height: 900, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 72 })
          .toBuffer();
        const cropUrl = dataUrl(crop, "image/jpeg");
        if (cropUrl.length <= 180_000) images.push(cropUrl);
      } catch {
        /* The full study image still stands without the closer crop. */
      }
    }
    return { images };
  } catch {
    return { limitation: "This picture is too large to send for study." };
  }
}
