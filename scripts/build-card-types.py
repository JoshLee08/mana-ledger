"""Build offline card-type metadata from MTGJSON's AtomicCards.json.gz."""

import argparse
import gzip
import json
from pathlib import Path


CARD_TYPES = ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant',
              'Kindred', 'Land', 'Planeswalker', 'Sorcery', 'Other']


def build_catalog(cards):
    masks = {}
    for name, faces in cards.items():
        mask = 0
        aliases = {name}
        for face in faces:
            if face.get('faceName'):
                aliases.add(face['faceName'])
            for card_type in face['types']:
                normalized = card_type.title()
                if normalized == 'Tribal':
                    normalized = 'Kindred'
                if normalized not in CARD_TYPES:
                    normalized = 'Other'
                mask |= 1 << CARD_TYPES.index(normalized)
        for alias in aliases:
            key = alias.strip().replace('’', "'").replace('‘', "'").lower()
            masks[key] = masks.get(key, 0) | mask
    return dict(sorted(masks.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('atomic_cards_json_gz', type=Path)
    args = parser.parse_args()
    with gzip.open(args.atomic_cards_json_gz, 'rt', encoding='utf-8') as source:
        data = json.load(source)
    result = {'types': CARD_TYPES, 'cards': build_catalog(data['data'])}
    path = Path(__file__).resolve().parents[1] / 'card-types.js'
    path.write_text(
        '// Generated from MTGJSON AtomicCards (' + data['meta']['date'] + '). '
        'See scripts/build-card-types.py.\nconst cardTypeCatalog = '
        + json.dumps(result, ensure_ascii=False, separators=(',', ':')) + ';\n',
        encoding='utf-8',
    )


if __name__ == '__main__':
    main()
