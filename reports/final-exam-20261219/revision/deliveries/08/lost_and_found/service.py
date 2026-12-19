"""Business rules for the lost-and-found log.

The four rules from the requester are implemented here, on top of the SQLite
store in ``lost_and_found.store``:

Rule 1  A member can file a claim on a stored item and can see whether that
        claim is pending, accepted or rejected.
Rule 2  If a second member claims an item that already has a pending claim,
        the system FLAGS the conflict for the organizer instead of deciding
        automatically. Both claims stay pending, the item stays
        ``claim_pending``, and the conflict shows up in the organizer view.
Rule 3  The organizer can accept or reject a claim. At most one claim per item
        can be accepted; accepting a claim marks the item ``returned`` and
        rejects (voids) every other pending claim on that item.
Rule 4  The organizer can mark a stored item as ``disposed``. Disposed and
        returned items accept no new claims (clear error message).

All methods return plain dicts so the CLI and the tests can use them directly.
"""

from __future__ import annotations

from .store import Store, utc_now

#: Statuses that refuse new claims (Rule 4).
CLOSED_ITEM_STATUSES = ("returned", "disposed")


class LostAndFoundError(Exception):
    """Base class for expected, user-facing errors."""


class ItemNotFound(LostAndFoundError):
    pass


class ClaimNotFound(LostAndFoundError):
    pass


class RuleViolation(LostAndFoundError):
    """An action was refused because it would break one of the rules."""


def _clean_member(member: str) -> str:
    if member is None or not str(member).strip():
        raise RuleViolation("A member name or ID is required to file a claim.")
    return str(member).strip()


def _item_dict(row) -> dict:
    return {
        "id": row["id"],
        "category": row["category"],
        "date_found": row["date_found"],
        "description": row["description"],
        "status": row["status"],
    }


def _claim_dict(row) -> dict:
    return {
        "claim_id": row["id"],
        "item_id": row["item_id"],
        "member": row["member"],
        "status": row["status"],
        "note": row["note"],
        "created_at": row["created_at"],
        "decided_at": row["decided_at"],
    }


class LostAndFound:
    """The application service: items, claims, conflicts and organizer actions."""

    def __init__(self, db_path=None, store=None):
        self.store = store if store is not None else Store(db_path)

    # ------------------------------------------------------------- lifecycle
    def close(self) -> None:
        self.store.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()
        return False

    def reset(self) -> int:
        """Reload the ten deterministic mock items (wipes all claims)."""
        return self.store.reset()

    def ensure_seeded(self) -> bool:
        """Seed the mock items if the database is empty. True if seeded now."""
        return self.store.seed_if_empty()

    # ----------------------------------------------------------------- items
    def list_items(self, status=None) -> list:
        return [_item_dict(r) for r in self.store.list_items(status)]

    def get_item(self, item_id: str) -> dict:
        row = self.store.get_item(item_id)
        if row is None:
            raise ItemNotFound(f"No item with id {item_id!r}.")
        return _item_dict(row)

    # ---------------------------------------------------------------- Rule 1
    def file_claim(self, item_id: str, member: str) -> dict:
        """File a claim on a stored item (Rule 1) and flag conflicts (Rule 2).

        Returns a dict describing the new claim, including ``conflict_flagged``.
        """
        member = _clean_member(member)
        item = self.get_item(item_id)

        # Rule 4: returned / disposed items accept no new claims.
        if item["status"] in CLOSED_ITEM_STATUSES:
            raise RuleViolation(
                f"Item {item['id']} is {item['status']} and accepts no new claims."
            )

        with self.store.transaction():
            # Re-read inside the transaction so the decision uses fresh data.
            item = self.get_item(item_id)
            if item["status"] in CLOSED_ITEM_STATUSES:
                raise RuleViolation(
                    f"Item {item['id']} is {item['status']} and accepts no new claims."
                )

            existing = self.store.list_claims(item_id=item_id, status="pending")
            for claim in existing:
                if claim["member"].lower() == member.lower():
                    raise RuleViolation(
                        f"{member} already has a pending claim on item {item_id}."
                    )

            claim_id = self.store.add_claim(item_id, member)

            # Rule 2: a second (or later) pending claim is a conflict for the
            # organizer. We record it and leave every claim pending.
            conflict_ids = []
            for other in existing:
                conflict_ids.append(
                    self.store.add_conflict(item_id, claim_id, other["id"])
                )

            if item["status"] == "stored":
                self.store.set_item_status(item_id, "claim_pending")

        result = self.claim_status(claim_id)
        result["conflict_flagged"] = bool(conflict_ids)
        result["conflict_ids"] = conflict_ids
        if conflict_ids:
            result["message"] = (
                f"Claim #{claim_id} filed by {member} on {item_id}. This item "
                "already had a pending claim, so the conflict has been FLAGGED "
                "for the organizer. Both claims stay pending; the organizer "
                "will decide."
            )
        else:
            result["message"] = (
                f"Claim #{claim_id} filed by {member} on {item_id}. "
                "Status: pending."
            )
        return result

    def claim_status(self, claim_id: int) -> dict:
        """Return one claim with its item, so a member can see its status."""
        row = self.store.get_claim(claim_id)
        if row is None:
            raise ClaimNotFound(f"No claim with id {claim_id!r}.")
        claim = _claim_dict(row)
        item = self.store.get_item(claim["item_id"])
        claim["item"] = _item_dict(item) if item is not None else None
        claim["status_label"] = {
            "pending": "pending",
            "accepted": "accepted",
            "rejected": "rejected",
        }[claim["status"]]
        return claim

    def member_claims(self, member: str) -> list:
        """Every claim filed by one member, newest first (Rule 1 visibility)."""
        member = _clean_member(member)
        # Case-insensitive match so "Alice" and "alice" are the same member.
        rows = [
            row
            for row in self.store.list_claims()
            if row["member"].lower() == member.lower()
        ]
        out = []
        for row in rows:
            claim = _claim_dict(row)
            item = self.store.get_item(claim["item_id"])
            claim["item"] = _item_dict(item) if item is not None else None
            out.append(claim)
        out.sort(key=lambda c: c["claim_id"], reverse=True)
        return out

    # ---------------------------------------------------------------- Rule 3
    def accept_claim(self, claim_id: int) -> dict:
        """Accept a pending claim: item -> returned, other claims rejected."""
        with self.store.transaction():
            claim = self._pending_claim(claim_id)
            item = self.get_item(claim["item_id"])
            if item["status"] == "disposed":
                raise RuleViolation(
                    f"Item {item['id']} is disposed; its claims cannot be accepted."
                )
            if item["status"] == "returned":
                raise RuleViolation(
                    f"Item {item['id']} is already returned; another claim cannot "
                    "be accepted."
                )

            self.store.set_claim_status(claim_id, "accepted", note="accepted by organizer")
            self.store.set_item_status(item["id"], "returned")

            voided = []
            for other in self.store.list_claims(item_id=item["id"], status="pending"):
                if other["id"] == claim_id:
                    continue
                self.store.set_claim_status(
                    other["id"],
                    "rejected",
                    note="voided: another claim on this item was accepted",
                )
                voided.append(other["id"])

            self.store.resolve_conflicts_for_item(item["id"])

        return {
            "claim_id": claim_id,
            "item_id": item["id"],
            "member": claim["member"],
            "item_status": "returned",
            "voided_claim_ids": voided,
            "message": (
                f"Claim #{claim_id} by {claim['member']} accepted. Item "
                f"{item['id']} is now returned."
                + (
                    f" Voided other claim(s): {', '.join('#' + str(c) for c in voided)}."
                    if voided
                    else ""
                )
            ),
        }

    def reject_claim(self, claim_id: int, reason: str = "") -> dict:
        """Reject a pending claim. The item returns to 'stored' if unclaimed."""
        with self.store.transaction():
            claim = self._pending_claim(claim_id)
            note = "rejected by organizer" + (f": {reason}" if reason else "")
            self.store.set_claim_status(claim_id, "rejected", note=note)

            item = self.get_item(claim["item_id"])
            remaining = self.store.count_claims(item["id"], "pending")
            if remaining == 0 and item["status"] == "claim_pending":
                self.store.set_item_status(item["id"], "stored")

            # A conflict row is only meaningful while both of its claims are
            # pending, so every row touching the claim just rejected is now
            # stale and must be closed -- even when two or more other claims
            # on the same item are still pending (e.g. three claims, one
            # rejected: the two rows naming the rejected claim are resolved,
            # the row between the two survivors stays open).
            resolved = self.store.resolve_conflicts_for_claim(claim_id)
            if remaining < 2:
                # No conflict can exist with fewer than two pending claims.
                resolved += self.store.resolve_conflicts_for_item(item["id"])
            item_status = self.get_item(item["id"])["status"]

        return {
            "claim_id": claim_id,
            "item_id": item["id"],
            "member": claim["member"],
            "item_status": item_status,
            "remaining_pending": remaining,
            "resolved_conflicts": resolved,
            "message": (
                f"Claim #{claim_id} by {claim['member']} rejected. "
                f"Item {item['id']} is now {item_status}."
            ),
        }

    def _pending_claim(self, claim_id: int) -> dict:
        row = self.store.get_claim(claim_id)
        if row is None:
            raise ClaimNotFound(f"No claim with id {claim_id!r}.")
        claim = _claim_dict(row)
        if claim["status"] != "pending":
            raise RuleViolation(
                f"Claim #{claim_id} is already {claim['status']} and cannot be "
                "decided again."
            )
        return claim

    # ---------------------------------------------------------------- Rule 4
    def dispose_item(self, item_id: str) -> dict:
        """Mark a stored item as disposed (Rule 4)."""
        with self.store.transaction():
            item = self.get_item(item_id)
            if item["status"] == "disposed":
                raise RuleViolation(f"Item {item_id} is already disposed.")
            if item["status"] == "returned":
                raise RuleViolation(
                    f"Item {item_id} is already returned and cannot be disposed."
                )
            if item["status"] == "claim_pending":
                raise RuleViolation(
                    f"Item {item_id} has a pending claim; accept or reject the "
                    "claim before disposing of it."
                )
            self.store.set_item_status(item_id, "disposed")

        return {
            "item_id": item_id,
            "item_status": "disposed",
            "message": f"Item {item_id} marked as disposed.",
        }

    # ------------------------------------------------------- organizer view
    def organizer_view(self) -> dict:
        """Everything the organizer needs: items, pending claims, conflicts."""
        items = self.list_items()
        pending = []
        for item in items:
            for row in self.store.list_claims(item_id=item["id"], status="pending"):
                claim = _claim_dict(row)
                claim["item"] = item
                pending.append(claim)

        conflicts = []
        for row in self.store.list_conflicts(open_only=True):
            # Rule 2 defines a conflict as two PENDING claims on one item. A
            # row whose claim has since been decided is stale; it is closed by
            # reject_claim/accept_claim, and skipped here as a safety net so a
            # database written by an older build cannot inflate the count.
            if (
                row["claim_status"] != "pending"
                or row["other_claim_status"] != "pending"
            ):
                continue
            conflicts.append(
                {
                    "conflict_id": row["id"],
                    "item_id": row["item_id"],
                    "item_description": row["item_description"],
                    "item_status": row["item_status"],
                    "claim_id": row["claim_id"],
                    "claim_member": row["claim_member"],
                    "claim_status": row["claim_status"],
                    "other_claim_id": row["other_claim_id"],
                    "other_member": row["other_member"],
                    "other_claim_status": row["other_claim_status"],
                    "created_at": row["created_at"],
                }
            )

        return {
            "items": items,
            "pending_claims": pending,
            "conflicts": conflicts,
            "counts": {
                "items": len(items),
                "pending_claims": len(pending),
                "open_conflicts": len(conflicts),
            },
            "generated_at": utc_now(),
        }
