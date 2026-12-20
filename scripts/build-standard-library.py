#!/usr/bin/env python3
"""Build the official standard catalog from the decks supplied for this library.

Artwork is written over the published catalog path for that deck. Files for
decks that are no longer official are left in place so older notes can still
open, but they are not part of the catalog.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import subprocess
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMPORTS = Path("/tmp/tos-library-parts/ASSEMBLED_LIBRARY/IMPORTS")
PUBLIC = ROOT / "public" / "cards" / "catalog"
OUT_JSON = ROOT / "src" / "lib" / "cards" / "library-cards.json"
OUT_VERSION = ROOT / "src" / "lib" / "cards" / "catalog-version.ts"
PROVENANCE = ROOT / "data" / "standard-library" / "provenance.json"
SOURCES = ROOT / "data" / "standard-library" / "sources"
LOCAL_IMPORTS = ROOT / "data" / "standard-library" / "imports"

ATTACHED = Path("/workspace/attachments")

DECKS = [
    {
        "slug": "rider-waite-smith",
        "name": "Rider–Waite–Smith",
        "aliases": ["Rider-Waite-Smith", "Rider–Waite–Smith"],
        "archive": "rider-waite-smith-2.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "visconti-sforza",
        "name": "Visconti–Sforza",
        "aliases": ["Visconti-Sforza", "Visconti Sforza"],
        "archive": "visconti-sforza-2.zip",
        "archive_root": ATTACHED,
        "cards": 74,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "sola-busca",
        "name": "Sola Busca",
        "aliases": ["Sola Busca"],
        "archive": "sola-busca-2.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "marseille-dodal",
        "name": "Tarot de Marseille — Jean Dodal",
        "aliases": ["Jean Dodal", "Marseille — Jean Dodal"],
        "archive": "tarot-de-marseille-jean-dodal.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "historical",
    },
    {
        "slug": "marseille",
        "name": "Tarot de Besançon — Lequart",
        "aliases": ["Marseille", "Tarot de Marseille", "Besançon", "Besancon"],
        "archive": "tarot-de-besan-on-lequart.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "florentine-minchiate",
        "name": "Florentine Minchiate — Baragioli",
        "aliases": ["Florentine Minchiate", "Minchiate"],
        "archive": "florentine-minchiate-baragioli.zip",
        "archive_root": ATTACHED,
        "cards": 97,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "historical",
    },
    {
        "slug": "etteilla-i-basan",
        "name": "Grand Etteilla I — Basan",
        "aliases": ["Etteilla I — Basan"],
        "archive": "grand-etteilla-i-basan.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "compatible-replacement",
    },
    {
        "slug": "etteilla-i-grimaud",
        "name": "Grand Etteilla I — Grimaud",
        "aliases": ["Etteilla I — Grimaud"],
        "archive": "grand-etteilla-i-grimaud.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "historical",
    },
    {
        "slug": "thoth",
        "name": "Thoth",
        "aliases": ["Thoth"],
        "archive": "thoth.zip",
        "archive_root": ATTACHED,
        "cards": 78,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "ttos-chromatic-calibration",
        "name": "TToS Chromatic Calibration",
        "aliases": ["Chromatic Calibration", "TToS Chromatic Calibration"],
        "archive": "ttos-chromatic-calibration.zip",
        "archive_root": ATTACHED,
        "cards": 38,
        "legacy_query": "v=7",
        "back_query": "v=7",
        "back_kind": "supplied-unverified",
        "back_name": "back/card-back.png",
        "back_file": "back.png",
    },
]


def sniff(data: bytes) -> str:
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    raise ValueError("unsupported image")


def place(slug: str, filename: str, data: bytes, query: str | None) -> str:
    sniff(data)
    folder = PUBLIC / slug
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / filename
    if not target.is_file() or target.read_bytes() != data:
        target.write_bytes(data)
    suffix = f"?{query}" if query else ""
    return f"/cards/catalog/{slug}/{filename}{suffix}"


def rows_of(archive: zipfile.ZipFile) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(archive.read("cards.csv").decode("utf-8-sig"))))


def back_bytes(archive: zipfile.ZipFile, spec: dict) -> bytes:
    names = set(archive.namelist())
    preferred = spec.get("back_name")
    if isinstance(preferred, str) and preferred in names:
        return archive.read(preferred)
    if "back/card-back.jpg" in names:
        return archive.read("back/card-back.jpg")
    if "card-back.jpg" in names:
        return archive.read("card-back.jpg")
    raise ValueError("missing card back")


def integer(value: str, fallback: int | None) -> int | None:
    text = value.strip()
    if not text:
        return fallback
    if not text.lstrip("-").isdigit():
        raise ValueError(f"not an integer: {value}")
    return int(text)


def main() -> None:
    if not IMPORTS.is_dir() and any(spec.get("archive_root", IMPORTS) == IMPORTS for spec in DECKS):
        raise SystemExit(f"Missing assembled imports: {IMPORTS}")
    decks = []
    provenance = []
    learn_urls: list[str] = []
    for spec in DECKS:
        root = spec.get("archive_root", IMPORTS)
        path = root / spec["archive"]
        if not path.is_file():
            raise SystemExit(f"Missing {path}")
        archive = zipfile.ZipFile(path)
        if archive.testzip():
            raise SystemExit(f"Corrupt {spec['archive']}")
        deck_json = json.loads(archive.read("deck.json"))
        rows = rows_of(archive)
        if len(rows) != spec["cards"]:
            raise SystemExit(f"{spec['slug']} has {len(rows)} cards, expected {spec['cards']}")
        back_url = place(spec["slug"], spec.get("back_file", "back.jpg"), back_bytes(archive, spec), spec["back_query"])
        keys = set()
        cards = []
        formats = Counter()
        for row in rows:
            suit = row["suit"].strip()
            rank = row["rank"].strip()
            name = row["name"].strip()
            key = (suit.lower(), rank.lower())
            if not name or not suit or not rank or key in keys:
                raise SystemExit(f"Bad identity {spec['slug']} {name!r} {key}")
            keys.add(key)
            image_name = row["image"].strip()
            image_path = f"images/{image_name}"
            if image_path not in archive.namelist():
                raise SystemExit(f"Missing artwork {spec['slug']} {image_path}")
            image_bytes = archive.read(image_path)
            formats[sniff(image_bytes)] += 1
            image_url = place(spec["slug"], image_name, image_bytes, spec["legacy_query"])
            learn = row["learn_url"].strip()
            if not learn.startswith("https://"):
                raise SystemExit(f"Bad learning URL for {name}: {learn}")
            upright = row["upright"].strip()
            reversed_text = row["reversed"].strip()
            keywords = row["keywords"].strip()
            if not upright or not reversed_text:
                raise SystemExit(f"{spec['slug']} {name} is missing a meaning")
            cards.append(
                {
                    "name": name,
                    "suit": suit,
                    "rank": rank,
                    "keywords": keywords,
                    "upright": upright,
                    "reversed": reversed_text,
                    "image": image_url,
                    "sortOrder": integer(row["sort_order"], None),
                    "imageScale": integer(row["image_scale"], 100),
                    "imageScaleX": integer(row.get("image_scale_x", ""), None),
                    "imageX": integer(row["image_x"], 0),
                    "imageY": integer(row["image_y"], 0),
                    "imageRadius": integer(row["image_radius"], 2),
                    "learnUrl": learn,
                }
            )
            learn_urls.append(learn)
        if any(card["sortOrder"] is None for card in cards):
            raise SystemExit(f"{spec['slug']} is missing a sort order")
        cards.sort(key=lambda card: (card["sortOrder"], card["name"]))
        look = {
            "edge": deck_json["edge"],
            "edgeColor": deck_json["edgeColor"],
            "edgeSat": deck_json["edgeSat"],
            "edgeLight": deck_json["edgeLight"],
            "cardThickness": deck_json["cardThickness"],
            "cardRadius": deck_json["cardRadius"],
            "cardWidth": deck_json["cardWidth"],
            "cardLength": deck_json["cardLength"],
            "cardLocked": False,
            "cardTemplate": deck_json["cardTemplate"],
            "backX": deck_json["backX"],
            "backY": deck_json["backY"],
            "backScale": deck_json["backScale"],
            "backRotate": deck_json["backRotate"],
        }
        decks.append(
            {
                "slug": spec["slug"],
                "name": spec["name"],
                "aliases": spec["aliases"],
                "back": back_url,
                "look": look,
                "cards": cards,
            }
        )
        source = None
        if "sources.json" in archive.namelist():
            source = json.loads(archive.read("sources.json"))
            SOURCES.mkdir(parents=True, exist_ok=True)
            (SOURCES / f"{spec['slug']}.json").write_text(
                json.dumps(source, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        provenance.append(
            {
                "slug": spec["slug"],
                "name": spec["name"],
                "archive": spec["archive"],
                "cards": len(cards),
                "edition": source.get("edition") if isinstance(source, dict) else None,
                "imageSource": source.get("source") if isinstance(source, dict) else None,
                "back": spec["back_kind"],
                "backNote": source.get("back") if isinstance(source, dict) else "No sources.json was supplied with this archive.",
                "notes": source.get("notes") if isinstance(source, dict) else None,
                "licensing": "Unresolved. A historical date or a source URL is not proof that this scan may be redistributed.",
                "redistribution": "review-required",
                "imageFormats": sorted(formats),
            }
        )
        print(f"{spec['slug']}: {len(cards)} cards, back {back_url}, formats {dict(formats)}")

    card_total = sum(len(deck["cards"]) for deck in decks)
    deck_total = len(decks)
    if deck_total != len(DECKS) or card_total != sum(spec["cards"] for spec in DECKS):
        raise SystemExit(f"The catalog is not {len(DECKS)} decks and {sum(spec['cards'] for spec in DECKS)} cards")
    payload = {"decks": decks}
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:12]
    version = f"threshold-standard-library-v4-{card_total}-{digest}"
    payload["version"] = version
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT_VERSION.write_text(
        "// Generated by scripts/build-standard-library.py. Do not edit by hand.\n"
        f'export const CATALOG_VERSION = "{version}";\n',
        encoding="utf-8",
    )
    record = {
        "identifier": f"threshold-standard-library-v4-{card_total}",
        "version": version,
        "decks": deck_total,
        "cards": card_total,
        "learningUrls": len(learn_urls),
        "redistribution": "Private testing only. Redistribution of individual artworks is unresolved.",
        "entries": provenance,
    }
    PROVENANCE.parent.mkdir(parents=True, exist_ok=True)
    PROVENANCE.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    cleaned = subprocess.check_output(
        [
            "node",
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            "import { cleanLearnUrl } from './src/lib/links.ts';"
            "const urls = JSON.parse(process.argv[1]);"
            "const changed = [];"
            "for (const url of urls) {"
            "  const next = cleanLearnUrl(url);"
            "  if (next !== url) changed.push([url, next]);"
            "}"
            "process.stdout.write(JSON.stringify(changed));",
            json.dumps(learn_urls),
        ],
        cwd=ROOT,
        text=True,
    )
    changes = json.loads(cleaned)
    print("version", version)
    print("json bytes", OUT_JSON.stat().st_size)
    print("learn url normalizations", len(changes))
    if changes[:8]:
        print(json.dumps(changes[:8], ensure_ascii=False)[:2000])


if __name__ == "__main__":
    main()
