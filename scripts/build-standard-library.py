#!/usr/bin/env python3
"""Build the official fourteen-deck standard catalog from the assembled library.

Images that already match a published catalog file keep that path so older
journal snapshots still resolve. Changed artwork is written beside the old
file. Previous files are never deleted.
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

DECKS = [
    {
        "slug": "ttos-chromatic-calibration",
        "name": "TToS Chromatic Calibration",
        "aliases": ["Chromatic Calibration", "TToS Chromatic Calibration"],
        "archive": "TToS_Chromatic_Calibration_38.zip",
        "archive_root": LOCAL_IMPORTS,
        "cards": 38,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "supplied-unverified",
        "back_name": "back/reference.png",
        "back_file": "back.png",
    },
    {
        "slug": "this-might-hurt",
        "name": "This Might Hurt Tarot",
        "aliases": ["This Might Hurt"],
        "archive": "This_Might_Hurt_Tarot_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "rider-waite-smith",
        "name": "Rider–Waite–Smith",
        "aliases": ["Rider-Waite-Smith", "Rider–Waite–Smith"],
        "archive": "Rider_Waite_Smith_Curated.zip",
        "cards": 78,
        "legacy_query": "v=4",
        "back_query": "v=6",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "thoth",
        "name": "Thoth",
        "aliases": ["Thoth"],
        "archive": "Thoth_78_Curated.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "visconti-sforza",
        "name": "Visconti–Sforza",
        "aliases": ["Visconti-Sforza", "Visconti Sforza"],
        "archive": "Visconti_Sforza_Historical_74.zip",
        "cards": 74,
        "legacy_query": "v=4",
        "back_query": "v=4",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "sola-busca",
        "name": "Sola Busca",
        "aliases": ["Sola Busca"],
        "archive": "Sola_Busca_Historical_Names.zip",
        "cards": 78,
        "legacy_query": "v=4",
        "back_query": "v=4",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "marseille-dodal",
        "name": "Tarot de Marseille — Jean Dodal",
        "aliases": ["Jean Dodal", "Marseille — Jean Dodal"],
        "archive": "Tarot_de_Marseille_Jean_Dodal_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "historical",
    },
    {
        "slug": "marseille",
        "name": "Tarot de Besançon — Lequart",
        "aliases": ["Marseille", "Tarot de Marseille", "Besançon", "Besancon"],
        "archive": "Tarot_de_Besancon_Lequart_1890.zip",
        "cards": 78,
        "legacy_query": "v=4",
        "back_query": "v=4",
        "back_kind": "supplied-unverified",
    },
    {
        "slug": "florentine-minchiate",
        "name": "Florentine Minchiate — Baragioli",
        "aliases": ["Florentine Minchiate", "Minchiate"],
        "archive": "Florentine_Minchiate_Baragioli_97.zip",
        "cards": 97,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "historical",
    },
    {
        "slug": "etteilla-i-basan",
        "name": "Grand Etteilla I — Basan",
        "aliases": ["Etteilla I — Basan"],
        "archive": "Grand_Etteilla_I_Basan_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "compatible-replacement",
    },
    {
        "slug": "etteilla-i-grimaud",
        "name": "Grand Etteilla I — Grimaud",
        "aliases": ["Etteilla I — Grimaud"],
        "archive": "Grand_Etteilla_I_Grimaud_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "historical",
    },
    {
        "slug": "etteilla-ii-pussey",
        "name": "Grand Etteilla II — Pussey",
        "aliases": ["Etteilla II — Pussey"],
        "archive": "Grand_Etteilla_II_Pussey_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "compatible-replacement",
    },
    {
        "slug": "etteilla-ii-orsini",
        "name": "Grand Etteilla II — Orsini",
        "aliases": ["Etteilla II — Orsini"],
        "archive": "Grand_Etteilla_II_Orsini_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "compatible-replacement",
    },
    {
        "slug": "etteilla-iii-1870",
        "name": "Grand Etteilla III — 1870",
        "aliases": ["Etteilla III — 1870"],
        "archive": "Grand_Etteilla_III_1870_78.zip",
        "cards": 78,
        "legacy_query": None,
        "back_query": None,
        "back_kind": "compatible-replacement",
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
    legacy = folder / filename
    if legacy.is_file() and legacy.read_bytes() == data:
        suffix = f"?{query}" if query else ""
        return f"/cards/catalog/{slug}/{filename}{suffix}"
    if not legacy.exists():
        legacy.write_bytes(data)
        return f"/cards/catalog/{slug}/{filename}"
    curated = folder / "curated"
    curated.mkdir(parents=True, exist_ok=True)
    target = curated / filename
    if not target.is_file() or target.read_bytes() != data:
        target.write_bytes(data)
    return f"/cards/catalog/{slug}/curated/{filename}"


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
    if not IMPORTS.is_dir():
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

    if len(decks) != 14 or sum(len(deck["cards"]) for deck in decks) != 1067:
        raise SystemExit("The catalog is not 14 decks and 1067 cards")
    payload = {"decks": decks}
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:12]
    version = f"threshold-standard-library-v3-1067-{digest}"
    payload["version"] = version
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT_VERSION.write_text(
        "// Generated by scripts/build-standard-library.py. Do not edit by hand.\n"
        f'export const CATALOG_VERSION = "{version}";\n',
        encoding="utf-8",
    )
    record = {
        "identifier": "threshold-standard-library-v3-1067",
        "version": version,
        "decks": 14,
        "cards": 1067,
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
