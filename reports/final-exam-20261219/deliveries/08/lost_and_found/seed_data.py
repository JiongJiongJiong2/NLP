"""Deterministic mock data for the lost-and-found log.

Ten clearly labelled mock items. The list is fixed so that a reset always
produces exactly the same starting state (same IDs, dates, descriptions and
statuses). Nothing here is real personal data.

Each item is a dict with:
    id           unique identifier, e.g. "LF-001"
    category     short category label
    date_found   ISO date (YYYY-MM-DD) the item was found
    description  short description
    status       one of stored / claim_pending / returned / disposed
"""

from __future__ import annotations

#: The four legal item statuses.
ITEM_STATUSES = ("stored", "claim_pending", "returned", "disposed")

#: The three legal claim statuses a member can see.
CLAIM_STATUSES = ("pending", "accepted", "rejected")

#: Ten mock items. Nine are "stored"; one is already "returned" and one is
#: already "disposed" so that the read-only views show every status out of the
#: box. (That is 8 stored + 1 returned + 1 disposed = 10 items.)
SEED_ITEMS = [
    {
        "id": "LF-001",
        "category": "electronics",
        "date_found": "2026-09-02",
        "description": "Black wireless earbuds in a scuffed charging case (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-002",
        "category": "clothing",
        "date_found": "2026-09-03",
        "description": "Navy blue hoodie, size M, society logo on the chest (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-003",
        "category": "stationery",
        "date_found": "2026-09-05",
        "description": "Green A5 notebook with graph paper, name scribbled inside (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-004",
        "category": "keys",
        "date_found": "2026-09-08",
        "description": "Keyring with two brass keys and a red bottle-opener tag (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-005",
        "category": "bottle",
        "date_found": "2026-09-09",
        "description": "Stainless steel water bottle, dented lid, stickers on the side (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-006",
        "category": "documents",
        "date_found": "2026-09-11",
        "description": "Plastic folder with printed lecture handouts, no name (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-007",
        "category": "electronics",
        "date_found": "2026-09-12",
        "description": "USB-C phone charger with a frayed white cable (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-008",
        "category": "accessories",
        "date_found": "2026-09-15",
        "description": "Silver analogue wristwatch, cracked strap, stopped at 3:10 (MOCK ITEM)",
        "status": "stored",
    },
    {
        "id": "LF-009",
        "category": "clothing",
        "date_found": "2026-08-28",
        "description": "Grey scarf left in the common room, already collected (MOCK ITEM)",
        "status": "returned",
    },
    {
        "id": "LF-010",
        "category": "stationery",
        "date_found": "2026-08-21",
        "description": "Broken plastic ruler, kept too long and thrown away (MOCK ITEM)",
        "status": "disposed",
    },
]


def seed_items():
    """Return a fresh deep-ish copy of the seed items (safe to mutate)."""
    return [dict(item) for item in SEED_ITEMS]
