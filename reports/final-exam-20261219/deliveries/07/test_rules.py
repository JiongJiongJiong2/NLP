#!/usr/bin/env python3
"""Automated rule tests for the workshop registration system.

Standard library only. Run with:

    python3 test_rules.py

Each test uses its own throw-away SQLite file in a temporary directory, so the
real data/workshops.db is never touched. The script prints a PASS/FAIL line per
test plus a summary, and exits non-zero if anything failed.
"""

import contextlib
import io
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app import (  # noqa: E402
    DuplicateRegistration,
    NotConfirmed,
    NotRegistered,
    UnknownSession,
    WorkshopDB,
    main,
)


class BaseCase(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="workshop-test-")
        self.db_path = os.path.join(self.tmpdir, "workshops.db")
        self.db = WorkshopDB(self.db_path)

    def tearDown(self):
        try:
            self.db.close()
        except Exception:
            pass
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def reopen(self):
        """Simulate an application restart against the same database file."""
        self.db.close()
        self.db = WorkshopDB(self.db_path)
        return self.db

    def fill(self, code, names):
        for name in names:
            self.db.register(name, code)


class TestSeedData(BaseCase):
    def test_exactly_three_sessions_and_one_full(self):
        sessions = self.db.sessions()
        self.assertEqual(len(sessions), 3, "expected exactly three mock sessions")
        self.assertEqual([s["code"] for s in sessions], ["W1", "W2", "W3"])
        full = [s for s in sessions if s["status"] == "FULL"]
        self.assertEqual(len(full), 1, "exactly one session must start full")
        self.assertEqual(full[0]["code"], "W2")
        self.assertEqual(full[0]["confirmed"], full[0]["capacity"])
        for s in sessions:
            self.assertGreater(s["capacity"], 0)
            self.assertLessEqual(s["confirmed"], s["capacity"])

    def test_seeding_is_idempotent(self):
        before = self.db.sessions()
        self.reopen()
        self.reopen()
        after = self.db.sessions()
        self.assertEqual(before, after, "restart must not duplicate or change sessions")
        confirmed, waiting = self.db.participants("W2")
        self.assertEqual(len(confirmed), 2)
        self.assertEqual(len(waiting), 0)


class TestRule1MemberActions(BaseCase):
    def test_view_register_cancel_and_status(self):
        # view: sessions are listed with capacity/confirmed/waiting/status
        w1 = [s for s in self.db.sessions() if s["code"] == "W1"][0]
        self.assertEqual((w1["capacity"], w1["confirmed"], w1["waiting"]), (3, 0, 0))
        self.assertEqual(w1["status"], "OPEN")

        # register -> CONFIRMED
        self.assertEqual(self.db.register("Cara Lee", "W1"), "CONFIRMED")
        info = self.db.status_of("Cara Lee", "W1")
        self.assertEqual(info["status"], "CONFIRMED")
        self.assertIsNone(info["position"])
        self.assertFalse(info["checked_in"])

        # cancel -> no longer registered
        old, promoted = self.db.cancel("Cara Lee", "W1")
        self.assertEqual(old, "CONFIRMED")
        self.assertIsNone(promoted)
        self.assertIsNone(self.db.status_of("Cara Lee", "W1"))

    def test_unknown_session_is_rejected(self):
        with self.assertRaises(UnknownSession):
            self.db.register("Cara Lee", "NOPE")


class TestRule2NoDuplicateRegistration(BaseCase):
    def test_duplicate_rejected_and_counts_unchanged(self):
        self.db.register("Dan Ho", "W1")
        before = [s for s in self.db.sessions() if s["code"] == "W1"][0]
        with self.assertRaises(DuplicateRegistration) as ctx:
            self.db.register("Dan Ho", "W1")
        self.assertIn("already registered", str(ctx.exception))
        after = [s for s in self.db.sessions() if s["code"] == "W1"][0]
        self.assertEqual(before, after, "a rejected duplicate must not change counts")
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["Dan Ho"])
        self.assertEqual(waiting, [])

    def test_reregister_after_cancel_is_allowed_without_duplicates(self):
        self.db.register("Dan Ho", "W1")
        self.db.cancel("Dan Ho", "W1")
        self.assertEqual(self.db.register("Dan Ho", "W1"), "CONFIRMED")
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["Dan Ho"])
        self.assertEqual(len(confirmed) + len(waiting), 1)

    def test_duplicate_on_waiting_list_also_rejected(self):
        self.fill("W2", ["Eve", "Fay"])  # W2 is seeded full
        self.assertEqual(self.db.register("Gus", "W2"), "WAITING")
        with self.assertRaises(DuplicateRegistration):
            self.db.register("Gus", "W2")


class TestRule3WaitingListFifoAndPromotion(BaseCase):
    def test_full_session_queues_in_order(self):
        self.fill("W1", ["M1", "M2", "M3"])  # capacity 3 -> now full
        self.assertEqual(self.db.register("M4", "W1"), "WAITING")
        self.assertEqual(self.db.register("M5", "W1"), "WAITING")
        self.assertEqual(self.db.status_of("M4", "W1")["position"], 1)
        self.assertEqual(self.db.status_of("M5", "W1")["position"], 2)
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["M1", "M2", "M3"])
        self.assertEqual([p["member"] for p in waiting], ["M4", "M5"])

    def test_cancel_promotes_earliest_waiting_member(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.fill("W1", ["M4", "M5"])
        old, promoted = self.db.cancel("M2", "W1")
        self.assertEqual(old, "CONFIRMED")
        self.assertEqual(promoted, "M4", "earliest waiting member must be promoted")
        self.assertEqual(self.db.status_of("M4", "W1")["status"], "CONFIRMED")
        self.assertEqual(self.db.status_of("M5", "W1")["status"], "WAITING")
        self.assertEqual(self.db.status_of("M5", "W1")["position"], 1)
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["M1", "M3", "M4"])
        self.assertEqual([p["member"] for p in waiting], ["M5"])

    def test_cancelling_waiting_member_does_not_promote(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.fill("W1", ["M4", "M5"])
        old, promoted = self.db.cancel("M5", "W1")
        self.assertEqual(old, "WAITING")
        self.assertIsNone(promoted)
        self.assertEqual(self.db.status_of("M4", "W1")["status"], "WAITING")

    def test_capacity_never_exceeded(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.fill("W1", ["M4", "M5", "M6"])
        w1 = [s for s in self.db.sessions() if s["code"] == "W1"][0]
        self.assertEqual(w1["confirmed"], 3)
        self.assertEqual(w1["waiting"], 3)
        self.assertLessEqual(w1["confirmed"], w1["capacity"])

    def test_database_trigger_blocks_overflow(self):
        self.fill("W1", ["M1", "M2", "M3"])
        sid = self.db._session_id("W1")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.conn.execute(
                "INSERT INTO registrations (session_id, member, status, created_at) "
                "VALUES (?, 'Sneaky', 'CONFIRMED', 'now')",
                (sid,),
            )


class TestRule4OrganizerCheckIn(BaseCase):
    def test_participant_list_shows_both_lists_and_checkin_state(self):
        self.fill("W1", ["M1", "M2", "M3", "M4"])
        self.db.check_in("M1", "W1")
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["M1", "M2", "M3"])
        self.assertEqual([p["checked_in"] for p in confirmed], [1, 0, 0])
        self.assertEqual([p["member"] for p in waiting], ["M4"])

    def test_checkin_confirmed_participant(self):
        self.db.register("M1", "W1")
        self.assertTrue(self.db.check_in("M1", "W1"))
        self.assertTrue(self.db.status_of("M1", "W1")["checked_in"])
        self.assertFalse(self.db.check_in("M1", "W1"), "second check-in is a no-op")

    def test_checkin_waiting_participant_rejected(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.db.register("M4", "W1")
        with self.assertRaises(NotConfirmed) as ctx:
            self.db.check_in("M4", "W1")
        self.assertIn("waiting list", str(ctx.exception))
        self.assertFalse(self.db.status_of("M4", "W1")["checked_in"])

    def test_checkin_unregistered_member_rejected(self):
        with self.assertRaises(NotRegistered):
            self.db.check_in("Nobody", "W1")

    def test_database_trigger_blocks_checkin_of_waiting_member(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.db.register("M4", "W1")
        sid = self.db._session_id("W1")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.conn.execute(
                "UPDATE registrations SET checked_in = 1 "
                "WHERE session_id = ? AND member = 'M4'",
                (sid,),
            )


class TestRestartPersistence(BaseCase):
    def test_registrations_waiting_order_cancellations_checkins_survive(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.fill("W1", ["M4", "M5"])          # waiting: M4 (1), M5 (2)
        self.db.register("M6", "W3")
        self.db.check_in("M1", "W1")
        self.db.cancel("M2", "W1")             # promotes M4

        self.reopen()

        self.assertEqual(len(self.db.sessions()), 3, "restart must not duplicate sessions")
        self.assertEqual(self.db.status_of("M1", "W1")["checked_in"], True)
        self.assertIsNone(self.db.status_of("M2", "W1"), "cancellation must survive restart")
        self.assertEqual(self.db.status_of("M4", "W1")["status"], "CONFIRMED")
        self.assertEqual(self.db.status_of("M5", "W1")["position"], 1)
        self.assertEqual(self.db.status_of("M6", "W3")["status"], "CONFIRMED")
        confirmed, waiting = self.db.participants("W1")
        self.assertEqual([p["member"] for p in confirmed], ["M1", "M3", "M4"])
        self.assertEqual([p["member"] for p in waiting], ["M5"])

    def test_cancelled_seed_registration_is_not_reseeded(self):
        self.db.cancel("Alice Chan", "W2")
        self.reopen()
        self.assertIsNone(
            self.db.status_of("Alice Chan", "W2"),
            "restart must not re-add a cancelled seeded registration",
        )
        confirmed, _ = self.db.participants("W2")
        self.assertEqual([p["member"] for p in confirmed], ["Ben Wong"])

    def test_database_file_is_created_automatically(self):
        nested = os.path.join(self.tmpdir, "data", "workshops.db")
        self.assertFalse(os.path.exists(nested))
        with WorkshopDB(nested) as fresh:
            self.assertEqual(len(fresh.sessions()), 3)
        self.assertTrue(os.path.exists(nested))


class TestMemberIdentityTrimming(BaseCase):
    """README "Member identity": surrounding spaces are trimmed.

    Regression for review-1: status_of() used to query with the raw argument,
    so a padded name produced a false "not registered".
    """

    def test_status_of_trims_surrounding_spaces(self):
        self.db.register("Cara Lee", "W1")
        info = self.db.status_of("  Cara Lee  ", "W1")
        self.assertIsNotNone(info, "a padded name must still find the registration")
        self.assertEqual(info["status"], "CONFIRMED")
        self.assertIsNone(self.db.status_of("Cara Lee", "W3"))

    def test_status_of_trims_for_waiting_position(self):
        self.fill("W1", ["M1", "M2", "M3"])
        self.db.register("M4", "W1")
        self.assertEqual(self.db.status_of(" M4 ", "W1")["position"], 1)

    def test_status_of_trims_session_code(self):
        self.db.register("Cara Lee", "W1")
        self.assertIsNotNone(self.db.status_of("Cara Lee", " w1 "))


class TestCliLayer(BaseCase):
    """The CLI passes argparse values straight through, so it must behave the same."""

    def cli(self, *argv):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = main(["--db", self.db_path] + list(argv))
        return code, buf.getvalue()

    def test_cli_status_with_padded_name_is_not_a_false_negative(self):
        code, out = self.cli("register", "--name", " Cara Lee ", "--session", "W1")
        self.assertEqual(code, 0)
        self.assertIn("CONFIRMED", out)

        code, out = self.cli("status", "--name", " Cara Lee ", "--session", "W1")
        self.assertEqual(code, 0)
        self.assertIn("CONFIRMED", out)
        self.assertNotIn("not registered", out)
        self.assertNotIn(" Cara Lee :", out, "the echoed name must be trimmed")

    def test_cli_register_on_full_session_reports_waiting_position(self):
        code, out = self.cli("register", "--name", " Gus Ho ", "--session", "W2")
        self.assertEqual(code, 0)
        self.assertIn("WAITING", out)
        self.assertIn("position 1", out)
        self.assertNotIn("Traceback", out)

    def test_cli_cancel_and_checkin_accept_padded_names(self):
        self.cli("register", "--name", "Cara Lee", "--session", "W1")
        code, out = self.cli("checkin", "--name", " Cara Lee ", "--session", "W1")
        self.assertEqual(code, 0)
        self.assertIn("checked in", out)
        code, out = self.cli("cancel", "--name", " Cara Lee ", "--session", "W1")
        self.assertEqual(code, 0)
        self.assertIn("cancelled", out)


def run():
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)

    bad = {t.id() for t, _ in list(result.failures) + list(result.errors)}
    ids = []

    def walk(s):
        for item in s:
            if isinstance(item, unittest.TestSuite):
                walk(item)
            else:
                ids.append(item.id())

    walk(suite)

    print("\n=== SUMMARY ===")
    for tid in ids:
        print("%s  %s" % ("FAIL" if tid in bad else "PASS", tid.split(".")[-1]))
    total = result.testsRun
    failed = len(bad)
    print("-" * 40)
    print("%d tests, %d passed, %d failed" % (total, total - failed, failed))
    print("RESULT: %s" % ("PASS" if failed == 0 else "FAIL"))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(run())
