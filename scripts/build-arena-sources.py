"""Build the Arena catalog from Scryfall and selected MTGJSON set files."""

import argparse
from collections import defaultdict
import gzip
import json
import re
from pathlib import Path

# Arena booster releases, rather than paper sets with a handful of Arena reprints.
BOOSTER_RELEASES = set("""
    xln rix dom m19 grn rna war m20 eld thb iko m21 znr khm stx afr mid vow neo snc
    dmu bro one mom mat ltr woe lci mkm otj mh3 blb dsk fdn dft tdm fin eoe tla ecl
    spm akr klr hbg
""".split())
# Bonus sheets confirmed in the corresponding Arena boosters by Wizards' reward distribution.
BONUS_PACKS = {
    "sta": "stx", "brr": "bro", "mul": "mom", "wot": "woe", "otp": "otj",
    "sis": "sir", "fca": "fin", "tle": "tla", "soa": "sos", "sds": "tre",
}
# These products have named tabletop decklists in MTGJSON.
DECK_PRODUCTS = {
    "msh": {"Welcome Deck", "Box Set"},
    "msc": {"Commander Deck"},
    "spm": {"Welcome Deck"},
}


def card_key(name):
    return name.strip().replace("’", "'").replace("‘", "'").lower()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("sets_json", type=Path)
    parser.add_argument("cards_jsonl_gz", type=Path)
    parser.add_argument("mtgjson_sets", type=Path, nargs="*")
    args = parser.parse_args()
    sets = {entry["code"]: entry for entry in json.loads(args.sets_json.read_text())["data"]}
    sources = {}
    front_faces = defaultdict(set)
    by_card = defaultdict(lambda: [set(), set(), set()])

    def add(key, code, kind):
        if code not in sets:
            return
        sources[code] = sets[code]["name"]
        by_card[key][kind].add(code)

    with gzip.open(args.cards_jsonl_gz, "rt", encoding="utf-8") as cards:
        for line in cards:
            card = json.loads(line)
            if "arena" not in card.get("games", []) or card["set_type"] == "token":
                continue
            key, code = card_key(card["name"]), card["set"]
            if faces := card.get("card_faces"):
                front_faces[card_key(faces[0]["name"])].add(key)
            add(key, code, 1)
            if code in BOOSTER_RELEASES and card.get("booster"):
                add(key, code, 0)
            if code in BONUS_PACKS:
                add(key, BONUS_PACKS[code], 0)
            # The first Marvel Universe bonus sheet belongs to Marvel's Spider-Man.
            if code == "mar" and card["collector_number"].isdigit() and int(card["collector_number"]) <= 40:
                add(key, "spm", 0)

    supplements = {}
    for path in args.mtgjson_sets:
        with gzip.open(path, "rt", encoding="utf-8") as data:
            release = json.load(data)["data"]
        supplements[release["code"].lower()] = release
    names_by_id = {
        card["uuid"]: card_key(card["name"])
        for release in supplements.values() for card in release["cards"]
    }
    for code, release in supplements.items():
        arena_packs = [pack for key, pack in release.get("booster", {}).items() if "arena" in key]
        for pack in arena_packs:
            for sheet in pack["sheets"].values():
                for uuid in sheet["cards"]:
                    if (key := names_by_id.get(uuid)) in by_card:
                        add(key, code, 0)

        for deck in release.get("decks", []):
            name = deck["name"]
            deck_type = deck["type"]
            if deck_type not in DECK_PRODUCTS.get(code, set()) or "Collector's Edition" in name:
                continue
            deck_id = code + "-deck-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
            if deck_type == "Welcome Deck":
                label = release["name"] + " Welcome Deck (" + name.removesuffix(" Deck") + ")"
            else:
                label = name.replace(" - ", " · ")
            included = [*(deck.get("commander") or []), *deck["mainBoard"]]
            for card in included:
                if (key := names_by_id.get(card["uuid"])) in by_card:
                    sources[deck_id] = label
                    by_card[key][2].add(deck_id)

    for name, full_names in front_faces.items():
        for full_name in full_names - {name}:
            for kind, codes in enumerate(by_card[full_name]):
                by_card[name][kind].update(codes)

    def newest_first(code):
        return (sets.get(code, {}).get("released_at", ""), code)

    result = {
        "names": dict(sorted(sources.items())),
        "cards": {
            key: [sorted(packs, key=newest_first, reverse=True),
                  sorted(printings - packs, key=newest_first, reverse=True), sorted(decks)]
            for key, (packs, printings, decks) in sorted(by_card.items())
        },
    }
    path = Path(__file__).resolve().parents[1] / "arena-sources.js"
    path.write_text(
        "// Generated from Scryfall and MTGJSON data. See scripts/build-arena-sources.py.\n"
        "const arenaSources = " + json.dumps(result, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
