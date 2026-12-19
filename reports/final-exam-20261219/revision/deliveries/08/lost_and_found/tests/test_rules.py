"""End-to-end evidence for the lost-and-found log.

Run with:  python3 -m unittest discover -s lost_and_found/tests -t . -v
       or: python3 lost_and_found/tests/test_rules.py

Every test uses its own temporary SQLite database, so the real data file is
never touched. Each of the four rules from the requester is exercised through
the public service API, and the CLI entry point is exercised in a subprocess.
"""

from __future__ import annotations

import ast
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from lost_and_found.seed_data import ITEM_STATUSES, SEED_ITEMS  # noqa: E402
from lost_and_found.service import (  # noqa: E402
    LostAndFound,
    RuleViolation,
    ClaimNotFound,
    ItemNotFound,
)


class BaseCase(unittest.TestCase):
    """Fresh temporary database, seeded with the ten mock items."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.db_path = os.path.join(self._tmp.name, "test_lost_and_found.db")
        self.app = LostAndFound(db_path=self.db_path)
        self.addCleanup(self._close_app)
        self.app.reset()

    def _close_app(self):
        try:
            self.app.close()
        except Exception:
            pass

    def reopen(self):
        """Close the app and open a brand-new instance on the same file."""
        self.app.close()
        self.app = LostAndFound(db_path=self.db_path)
        return self.app


# ---------------------------------------------------------------------------
# Seed data
# ---------------------------------------------------------------------------
class TestSeedData(BaseCase):
    def test_ten_items_with_all_required_fields(self):
        items = self.app.list_items()
        self.assertEqual(len(items), 10, "expected ten mock items")
        ids = [item["id"] for item in items]
        self.assertEqual(len(set(ids)), 10, "item ids must be unique")
        for item in items:
            self.assertTrue(item["id"])
            self.assertTrue(item["category"], item["id"])
            self.assertRegex(item["date_found"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertTrue(item["description"], item["id"])
            self.assertIn(item["status"], ITEM_STATUSES)

    def test_seed_statuses_are_valid(self):
        # The seed ships stored / returned / disposed items; claim_pending is
        # reached by filing a claim (see TestRule1ClaimOnStoredItem).
        statuses = {item["status"] for item in self.app.list_items()}
        self.assertTrue(statuses <= set(ITEM_STATUSES), statuses)
        self.assertEqual(statuses, {"stored", "returned", "disposed"})

    def test_reset_is_deterministic(self):
        first = self.app.list_items()
        self.app.file_claim("LF-001", "alice")
        self.app.reset()
        second = self.app.list_items()
        self.assertEqual(first, second)
        self.assertEqual(self.app.store.list_claims(), [])

    def test_seed_if_empty_does_not_duplicate(self):
        self.assertFalse(self.app.ensure_seeded())
        self.assertEqual(len(self.app.list_items()), 10)


# ---------------------------------------------------------------------------
# Rule 1: file a claim on a stored item and see its status
# ---------------------------------------------------------------------------
class TestRule1ClaimOnStoredItem(BaseCase):
    def test_claim_on_stored_item_is_pending_and_visible_to_member(self):
        result = self.app.file_claim("LF-001", "alice")
        self.assertEqual(result["status"], "pending")
        self.assertFalse(result["conflict_flagged"])

        # The item is now claim_pending.
        self.assertEqual(self.app.get_item("LF-001")["status"], "claim_pending")

        # The member can see the claim and its status.
        mine = self.app.member_claims("alice")
        self.assertEqual(len(mine), 1)
        self.assertEqual(mine[0]["claim_id"], result["claim_id"])
        self.assertEqual(mine[0]["status"], "pending")
        self.assertEqual(mine[0]["item"]["id"], "LF-001")

        # ... and can look it up directly.
        self.assertEqual(self.app.claim_status(result["claim_id"])["status"], "pending")

    def test_member_sees_accepted_and_rejected_statuses(self):
        accepted = self.app.file_claim("LF-002", "alice")
        rejected = self.app.file_claim("LF-003", "alice")
        self.app.accept_claim(accepted["claim_id"])
        self.app.reject_claim(rejected["claim_id"], reason="not yours")

        by_id = {c["claim_id"]: c for c in self.app.member_claims("alice")}
        self.assertEqual(by_id[accepted["claim_id"]]["status"], "accepted")
        self.assertEqual(by_id[rejected["claim_id"]]["status"], "rejected")
        self.assertIn("not yours", by_id[rejected["claim_id"]]["note"])

    def test_claim_requires_member_name(self):
        with self.assertRaises(RuleViolation):
            self.app.file_claim("LF-001", "   ")

    def test_claim_on_unknown_item(self):
        with self.assertRaises(ItemNotFound):
            self.app.file_claim("LF-999", "alice")

    def test_same_member_cannot_double_claim_pending_item(self):
        self.app.file_claim("LF-001", "alice")
        with self.assertRaises(RuleViolation) as ctx:
            self.app.file_claim("LF-001", "Alice")
        self.assertIn("already has a pending claim", str(ctx.exception))


# ---------------------------------------------------------------------------
# Rule 2: second member -> conflict flagged, not auto-decided
# ---------------------------------------------------------------------------
class TestRule2ConflictFlagged(BaseCase):
    def test_second_claim_flags_conflict_and_stays_pending(self):
        first = self.app.file_claim("LF-004", "alice")
        second = self.app.file_claim("LF-004", "bob")

        # The system flags rather than decides.
        self.assertTrue(second["conflict_flagged"])
        self.assertEqual(second["conflict_ids"], [1])

        # Both claims remain pending; nothing was accepted or rejected.
        self.assertEqual(self.app.claim_status(first["claim_id"])["status"], "pending")
        self.assertEqual(self.app.claim_status(second["claim_id"])["status"], "pending")
        self.assertEqual(self.app.store.count_claims("LF-004", "accepted"), 0)
        self.assertEqual(self.app.store.count_claims("LF-004", "rejected"), 0)

        # The item stays claim_pending.
        self.assertEqual(self.app.get_item("LF-004")["status"], "claim_pending")

        # The conflict is visible in the organizer view.
        view = self.app.organizer_view()
        self.assertEqual(view["counts"]["open_conflicts"], 1)
        conflict = view["conflicts"][0]
        self.assertEqual(conflict["item_id"], "LF-004")
        self.assertEqual(
            {conflict["claim_member"], conflict["other_member"]}, {"alice", "bob"}
        )
        self.assertEqual(conflict["claim_status"], "pending")
        self.assertEqual(conflict["other_claim_status"], "pending")
        self.assertEqual(conflict["item_status"], "claim_pending")

    def test_third_claim_adds_more_conflicts(self):
        self.app.file_claim("LF-005", "alice")
        self.app.file_claim("LF-005", "bob")
        third = self.app.file_claim("LF-005", "carol")
        self.assertTrue(third["conflict_flagged"])
        self.assertEqual(len(third["conflict_ids"]), 2)
        # 1 conflict from bob's claim + 2 from carol's = 3 open conflicts.
        self.assertEqual(self.app.organizer_view()["counts"]["open_conflicts"], 3)
        self.assertEqual(self.app.store.count_claims("LF-005", "pending"), 3)

    def test_conflict_cleared_when_organizer_decides(self):
        first = self.app.file_claim("LF-006", "alice")
        self.app.file_claim("LF-006", "bob")
        self.assertEqual(self.app.organizer_view()["counts"]["open_conflicts"], 1)
        self.app.accept_claim(first["claim_id"])
        self.assertEqual(self.app.organizer_view()["counts"]["open_conflicts"], 0)


# ---------------------------------------------------------------------------
# Rule 3: organizer accept / reject, at most one accepted
# ---------------------------------------------------------------------------
class TestRule3OrganizerDecisions(BaseCase):
    def test_accept_marks_returned_and_voids_other_claims(self):
        alice = self.app.file_claim("LF-007", "alice")
        bob = self.app.file_claim("LF-007", "bob")

        result = self.app.accept_claim(alice["claim_id"])
        self.assertEqual(result["item_status"], "returned")
        self.assertEqual(result["voided_claim_ids"], [bob["claim_id"]])

        self.assertEqual(self.app.get_item("LF-007")["status"], "returned")
        self.assertEqual(self.app.claim_status(alice["claim_id"])["status"], "accepted")
        bob_claim = self.app.claim_status(bob["claim_id"])
        self.assertEqual(bob_claim["status"], "rejected")
        self.assertIn("voided", bob_claim["note"])

        # At most one accepted claim per item.
        self.assertEqual(self.app.store.count_claims("LF-007", "accepted"), 1)
        self.assertEqual(self.app.store.count_claims("LF-007", "pending"), 0)

    def test_cannot_accept_a_second_claim_on_same_item(self):
        alice = self.app.file_claim("LF-008", "alice")
        bob = self.app.file_claim("LF-008", "bob")
        self.app.accept_claim(alice["claim_id"])
        with self.assertRaises(RuleViolation) as ctx:
            self.app.accept_claim(bob["claim_id"])
        self.assertIn("already rejected", str(ctx.exception))
        self.assertEqual(self.app.store.count_claims("LF-008", "accepted"), 1)

    def test_cannot_accept_same_claim_twice(self):
        claim = self.app.file_claim("LF-001", "alice")
        self.app.accept_claim(claim["claim_id"])
        with self.assertRaises(RuleViolation) as ctx:
            self.app.accept_claim(claim["claim_id"])
        self.assertIn("already accepted", str(ctx.exception))

    def test_reject_returns_item_to_stored(self):
        claim = self.app.file_claim("LF-002", "alice")
        result = self.app.reject_claim(claim["claim_id"], reason="no proof of ownership")
        self.assertEqual(result["item_status"], "stored")
        self.assertEqual(self.app.get_item("LF-002")["status"], "stored")
        self.assertEqual(self.app.claim_status(claim["claim_id"])["status"], "rejected")

        # A rejected claim cannot be decided again.
        with self.assertRaises(RuleViolation):
            self.app.reject_claim(claim["claim_id"])

    def test_reject_one_of_two_keeps_item_claim_pending(self):
        alice = self.app.file_claim("LF-003", "alice")
        bob = self.app.file_claim("LF-003", "bob")
        self.app.reject_claim(alice["claim_id"])
        self.assertEqual(self.app.get_item("LF-003")["status"], "claim_pending")
        self.assertEqual(self.app.claim_status(bob["claim_id"])["status"], "pending")
        self.assertEqual(self.app.organizer_view()["counts"]["open_conflicts"], 0)

    def test_reject_one_of_three_clears_only_its_own_conflicts(self):
        """Regression: rejecting 1 of 3 claims must close the 2 rows naming it."""
        alice = self.app.file_claim("LF-005", "alice")
        bob = self.app.file_claim("LF-005", "bob")
        carol = self.app.file_claim("LF-005", "carol")
        self.assertEqual(self.app.organizer_view()["counts"]["open_conflicts"], 3)

        result = self.app.reject_claim(alice["claim_id"], reason="no proof")
        self.assertEqual(result["remaining_pending"], 2)
        self.assertEqual(result["resolved_conflicts"], 2)

        view = self.app.organizer_view()
        self.assertEqual(view["counts"]["open_conflicts"], 1)
        conflict = view["conflicts"][0]
        self.assertEqual(
            {conflict["claim_member"], conflict["other_member"]}, {"bob", "carol"}
        )
        self.assertEqual(conflict["claim_status"], "pending")
        self.assertEqual(conflict["other_claim_status"], "pending")
        for row in view["conflicts"]:
            self.assertNotIn(
                alice["claim_id"], (row["claim_id"], row["other_claim_id"])
            )

        # The two survivors are untouched and still pending.
        self.assertEqual(self.app.claim_status(bob["claim_id"])["status"], "pending")
        self.assertEqual(self.app.claim_status(carol["claim_id"])["status"], "pending")

    def test_unknown_claim_id(self):
        with self.assertRaises(ClaimNotFound):
            self.app.accept_claim(9999)


# ---------------------------------------------------------------------------
# Rule 4: dispose, and no claims on returned / disposed items
# ---------------------------------------------------------------------------
class TestRule4DisposeAndClosedItems(BaseCase):
    def test_dispose_stored_item(self):
        result = self.app.dispose_item("LF-001")
        self.assertEqual(result["item_status"], "disposed")
        self.assertEqual(self.app.get_item("LF-001")["status"], "disposed")

    def test_claim_on_disposed_item_is_refused(self):
        self.app.dispose_item("LF-001")
        with self.assertRaises(RuleViolation) as ctx:
            self.app.file_claim("LF-001", "alice")
        message = str(ctx.exception)
        self.assertIn("disposed", message)
        self.assertIn("accepts no new claims", message)
        self.assertEqual(self.app.store.list_claims(item_id="LF-001"), [])

    def test_claim_on_seeded_disposed_item_is_refused(self):
        self.assertEqual(self.app.get_item("LF-010")["status"], "disposed")
        with self.assertRaises(RuleViolation) as ctx:
            self.app.file_claim("LF-010", "alice")
        self.assertIn("disposed", str(ctx.exception))

    def test_claim_on_returned_item_is_refused(self):
        self.assertEqual(self.app.get_item("LF-009")["status"], "returned")
        with self.assertRaises(RuleViolation) as ctx:
            self.app.file_claim("LF-009", "alice")
        self.assertIn("returned", str(ctx.exception))

    def test_claim_on_item_returned_by_accept_is_refused(self):
        claim = self.app.file_claim("LF-002", "alice")
        self.app.accept_claim(claim["claim_id"])
        with self.assertRaises(RuleViolation) as ctx:
            self.app.file_claim("LF-002", "bob")
        self.assertIn("returned", str(ctx.exception))

    def test_cannot_dispose_item_with_pending_claim(self):
        self.app.file_claim("LF-003", "alice")
        with self.assertRaises(RuleViolation) as ctx:
            self.app.dispose_item("LF-003")
        self.assertIn("pending claim", str(ctx.exception))
        self.assertEqual(self.app.get_item("LF-003")["status"], "claim_pending")

    def test_cannot_dispose_returned_or_disposed_item(self):
        claim = self.app.file_claim("LF-004", "alice")
        self.app.accept_claim(claim["claim_id"])
        with self.assertRaises(RuleViolation):
            self.app.dispose_item("LF-004")
        with self.assertRaises(RuleViolation):
            self.app.dispose_item("LF-010")


# ---------------------------------------------------------------------------
# Persistence across restarts
# ---------------------------------------------------------------------------
class TestPersistence(BaseCase):
    def test_data_survives_reopen(self):
        alice = self.app.file_claim("LF-001", "alice")
        bob = self.app.file_claim("LF-001", "bob")          # conflict
        carol = self.app.file_claim("LF-002", "carol")
        self.app.accept_claim(carol["claim_id"])            # item returned
        self.app.dispose_item("LF-003")
        before_items = self.app.list_items()
        before_view = self.app.organizer_view()

        # Simulate an application restart: brand-new object, same file.
        self.reopen()

        self.assertEqual(self.app.list_items(), before_items)
        self.assertEqual(self.app.get_item("LF-001")["status"], "claim_pending")
        self.assertEqual(self.app.get_item("LF-002")["status"], "returned")
        self.assertEqual(self.app.get_item("LF-003")["status"], "disposed")
        self.assertEqual(self.app.claim_status(alice["claim_id"])["status"], "pending")
        self.assertEqual(self.app.claim_status(bob["claim_id"])["status"], "pending")
        self.assertEqual(self.app.claim_status(carol["claim_id"])["status"], "accepted")

        after_view = self.app.organizer_view()
        self.assertEqual(after_view["counts"], before_view["counts"])
        self.assertEqual(after_view["counts"]["open_conflicts"], 1)
        self.assertEqual(
            after_view["conflicts"][0]["item_id"], "LF-001"
        )

        # And the rules still hold after the restart.
        with self.assertRaises(RuleViolation):
            self.app.file_claim("LF-002", "dave")   # returned
        with self.assertRaises(RuleViolation):
            self.app.file_claim("LF-003", "dave")   # disposed

    def test_database_file_is_created_on_disk(self):
        self.assertTrue(os.path.exists(self.db_path))
        self.assertGreater(os.path.getsize(self.db_path), 0)


# ---------------------------------------------------------------------------
# CLI entry point (subprocess, real command line)
# ---------------------------------------------------------------------------
class TestCli(BaseCase):
    def run_cli(self, *args):
        env = dict(os.environ)
        env["PYTHONPATH"] = str(ROOT)
        env.pop("LOST_AND_FOUND_DB", None)
        return subprocess.run(
            [sys.executable, "-m", "lost_and_found", "--db", self.db_path, *args],
            cwd=str(ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )

    def test_cli_list_and_claim_and_organizer(self):
        listed = self.run_cli("list")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("LF-001", listed.stdout)
        self.assertIn("Items: 10", listed.stdout)

        first = self.run_cli("claim", "LF-005", "--member", "alice")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertIn("pending", first.stdout)

        second = self.run_cli("claim", "LF-005", "--member", "bob")
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("CONFLICT FLAGGED", second.stdout)

        view = self.run_cli("organizer")
        self.assertEqual(view.returncode, 0, view.stderr)
        self.assertIn("open conflicts: 1", view.stdout)
        self.assertIn("alice", view.stdout)
        self.assertIn("bob", view.stdout)

        mine = self.run_cli("my-claims", "--member", "alice")
        self.assertIn("PENDING", mine.stdout)

    def test_cli_organizer_reports_real_claim_statuses(self):
        """Regression: the CONFLICTS block must not claim both sides pending."""
        for member in ("alice", "bob", "carol"):
            filed = self.run_cli("claim", "LF-005", "--member", member)
            self.assertEqual(filed.returncode, 0, filed.stderr)

        before = self.run_cli("organizer")
        self.assertIn("open conflicts: 3", before.stdout)

        rejected = self.run_cli("reject", "1", "--reason", "no proof")
        self.assertEqual(rejected.returncode, 0, rejected.stderr)

        after = self.run_cli("organizer")
        self.assertEqual(after.returncode, 0, after.stderr)
        self.assertIn("open conflicts: 1", after.stdout)
        self.assertNotIn("both claims pending", after.stdout)
        self.assertIn("is pending", after.stdout)
        self.assertNotIn("alice", after.stdout.split("CONFLICTS")[1])

    def test_cli_refuses_claim_on_disposed_item(self):
        result = self.run_cli("claim", "LF-010", "--member", "alice")
        self.assertEqual(result.returncode, 1)
        self.assertIn("disposed", result.stderr)
        self.assertIn("accepts no new claims", result.stderr)


# ---------------------------------------------------------------------------
# Offline / stdlib-only guarantee
# ---------------------------------------------------------------------------
class TestStdlibOnly(unittest.TestCase):
    def test_no_third_party_imports(self):
        package = ROOT / "lost_and_found"
        # Python 3.8 and 3.9 lack stdlib_module_names. Keep their allowlist
        # explicit so the check still fails when a new dependency is added.
        supported_stdlib = {
            "__future__", "argparse", "ast", "contextlib", "datetime",
            "os", "pathlib", "sqlite3", "subprocess", "sys", "tempfile", "unittest",
        }
        allowed = set(getattr(sys, "stdlib_module_names", supported_stdlib))
        allowed.add("lost_and_found")
        offenders = []
        for path in package.rglob("*.py"):
            syntax = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            for node in ast.walk(syntax):
                if isinstance(node, ast.Import):
                    modules = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom) and node.level == 0:
                    modules = [node.module]
                else:
                    continue
                for module in modules:
                    if module.split(".", 1)[0] not in allowed:
                        offenders.append(f"{path.name}:{node.lineno}: {module}")
        self.assertEqual(offenders, [], f"non-stdlib imports found: {offenders}")

    def test_no_network_modules_used(self):
        package = ROOT / "lost_and_found"
        banned = ("socket", "urllib", "http.client", "requests", "ftplib", "smtplib")
        for path in package.rglob("*.py"):
            source = path.read_text(encoding="utf-8")
            for name in banned:
                self.assertNotIn(f"import {name}", source, f"{path.name} imports {name}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
