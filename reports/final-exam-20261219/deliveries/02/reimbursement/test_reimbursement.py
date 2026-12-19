"""Self-contained tests for reimbursement.py (stdlib unittest only).

Covers rule 1 (submission + own-claims-only visibility), rule 2 (three waiting
claims), rule 3 (approve/reject/pay transitions), rule 4 (budget warning),
input validation, the audit trail, persistence across restarts, idempotent
seeding, and a CLI smoke test that drives the real menu with piped input.

Run:  python3 -m unittest -v test_reimbursement
"""

import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import reimbursement as R  # noqa: E402


class BaseCase(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="reimb_test_")
        self.db = os.path.join(self.tmpdir, "test.db")
        self.svc = R.ReimbursementService(self.db)

    def tearDown(self):
        self.svc.close()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def submit(self, code="M001", amount="10.00", category="Stationery",
               date="2026-09-01", purpose="pens"):
        return self.svc.submit_claim(code, amount, category, date, purpose)

    def mid(self, code):
        """Member id for a member code (avoids hardcoding row ids)."""
        return self.svc.get_member(code)["id"]


class TestSeeding(BaseCase):
    def test_mock_data_present(self):
        codes = {m["code"] for m in self.svc.list_members()}
        self.assertEqual(codes, {"M001", "M002", "M003", "T001"})
        self.assertEqual(len(self.svc.list_claims()), 5)
        for claim in self.svc.list_claims():
            self.assertTrue(claim["purpose"].startswith("MOCK:"))
        for member in self.svc.list_members():
            self.assertTrue(member["name"].startswith("MOCK "))

    def test_seed_is_idempotent_across_restarts(self):
        before = len(self.svc.list_claims())
        self.svc.close()
        for _ in range(3):
            self.svc = R.ReimbursementService(self.db)
            self.assertEqual(len(self.svc.list_claims()), before)
            self.assertEqual(len(self.svc.list_members()), 4)
            self.svc.close()
        self.svc = R.ReimbursementService(self.db)

    def test_seed_does_not_reset_user_changes(self):
        claim_id = self.submit()
        self.svc.approve(claim_id)
        self.svc.close()
        self.svc = R.ReimbursementService(self.db)
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.APPROVED)

    def test_seed_budget_baseline(self):
        s = self.svc.budget_summary()
        self.assertEqual(s["budget_cents"], 500_000)
        self.assertEqual(s["committed_cents"], 8_050 + 25_000)  # APPROVED + PAID
        self.assertEqual(s["remaining_cents"], 500_000 - 33_050)


class TestRule1SubmissionAndVisibility(BaseCase):
    def test_submit_creates_waiting_claim_with_all_fields(self):
        claim_id = self.svc.submit_claim("M001", "123.45", "Equipment",
                                         "2026-09-20", "USB hub for workshop")
        claim = self.svc.get_claim(claim_id)
        self.assertEqual(claim["status"], R.WAITING)
        self.assertEqual(claim["amount_cents"], 12_345)
        self.assertEqual(claim["category"], "Equipment")
        self.assertEqual(claim["expense_date"], "2026-09-20")
        self.assertEqual(claim["purpose"], "USB hub for workshop")
        self.assertEqual(claim["member_code"], "M001")

    def test_member_sees_only_own_claims(self):
        alice = self.svc.get_member("M001")
        ben = self.svc.get_member("M002")
        alice_rows = self.svc.list_claims(member_id=alice["id"])
        ben_rows = self.svc.list_claims(member_id=ben["id"])
        self.assertTrue(alice_rows and ben_rows)
        self.assertEqual({r["member_code"] for r in alice_rows}, {"M001"})
        self.assertEqual({r["member_code"] for r in ben_rows}, {"M002"})
        self.assertNotEqual({r["id"] for r in alice_rows}, {r["id"] for r in ben_rows})

    def test_validation_rejects_bad_input(self):
        bad = [
            dict(amount="0"), dict(amount="-5"), dict(amount="abc"),
            dict(amount="10.999"), dict(amount=""),
            dict(date="2026-13-01"), dict(date="not-a-date"), dict(date=""),
            dict(category="   "), dict(purpose=""),
        ]
        for kwargs in bad:
            with self.subTest(**kwargs):
                with self.assertRaises(R.ValidationError):
                    self.submit(**kwargs)
        self.assertEqual(len(self.svc.list_claims()), 5)  # nothing was stored

    def test_amount_parsing_accepts_common_formats(self):
        self.assertEqual(R.parse_amount("120"), 12_000)
        self.assertEqual(R.parse_amount("120.5"), 12_050)
        self.assertEqual(R.parse_amount("1,200.00"), 120_000)
        self.assertEqual(R.parse_amount("HKD 9.99"), 999)

    def test_treasurer_cannot_submit(self):
        with self.assertRaises(R.ValidationError):
            self.submit(code="T001")


class TestRule2WaitingLimit(BaseCase):
    def test_fourth_waiting_claim_is_refused(self):
        # M003 already has 1 WAITING claim from the seed.
        m3 = self.mid("M003")
        self.assertEqual(self.svc.waiting_count(m3), 1)
        self.submit(code="M003", purpose="second")
        self.submit(code="M003", purpose="third")
        with self.assertRaises(R.ClaimLimitExceeded) as ctx:
            self.submit(code="M003", purpose="fourth")
        self.assertIn("3 claims waiting", str(ctx.exception))
        self.assertIn("limit is 3", str(ctx.exception))
        self.assertEqual(len(self.svc.list_claims(member_id=m3)), 3)

    def test_limit_frees_up_after_decision(self):
        m3 = self.mid("M003")
        self.submit(code="M003", purpose="second")
        self.submit(code="M003", purpose="third")
        waiting = [c for c in self.svc.list_claims(member_id=m3)
                   if c["status"] == R.WAITING]
        self.svc.reject(waiting[0]["id"])
        self.submit(code="M003", purpose="after rejection")  # now allowed
        self.assertEqual(self.svc.waiting_count(m3), 3)

    def test_non_waiting_claims_do_not_count(self):
        # M002 has 1 PAID + 1 REJECTED and 0 WAITING in the seed.
        m2 = self.mid("M002")
        self.assertEqual(self.svc.waiting_count(m2), 0)
        for i in range(3):
            self.submit(code="M002", purpose=f"waiting {i}")
        self.assertEqual(self.svc.waiting_count(m2), 3)
        self.assertEqual(len(self.svc.list_claims(member_id=m2)), 5)  # 2 old + 3 new
        with self.assertRaises(R.ClaimLimitExceeded):
            self.submit(code="M002", purpose="one too many")

    def test_limit_is_per_member(self):
        # M001 already has 1 WAITING claim from the seed, so 2 more fill it up.
        self.submit(code="M001", purpose="alice 2")
        self.submit(code="M001", purpose="alice 3")
        with self.assertRaises(R.ClaimLimitExceeded):
            self.submit(code="M001", purpose="alice 4")
        self.submit(code="M002", purpose="ben still fine")  # other member unaffected


class TestRule3Transitions(BaseCase):
    def test_approve_then_pay(self):
        claim_id = self.submit()
        self.svc.approve(claim_id)
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.APPROVED)
        self.svc.mark_paid(claim_id)
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.PAID)

    def test_reject_waiting(self):
        claim_id = self.submit()
        self.svc.reject(claim_id, reason="no receipt")
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.REJECTED)

    def test_paid_claim_cannot_be_approved_or_paid_again(self):
        claim_id = self.submit()
        self.svc.approve(claim_id)
        self.svc.mark_paid(claim_id)
        with self.assertRaises(R.InvalidTransition) as ctx:
            self.svc.approve(claim_id)
        self.assertIn("PAID", str(ctx.exception))
        with self.assertRaises(R.InvalidTransition) as ctx:
            self.svc.mark_paid(claim_id)
        self.assertIn("already PAID", str(ctx.exception))
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.PAID)

    def test_rejected_claim_cannot_be_approved_or_paid(self):
        claim_id = self.submit()
        self.svc.reject(claim_id)
        with self.assertRaises(R.InvalidTransition):
            self.svc.approve(claim_id)
        with self.assertRaises(R.InvalidTransition):
            self.svc.mark_paid(claim_id)
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.REJECTED)

    def test_waiting_claim_cannot_be_marked_paid(self):
        claim_id = self.submit()
        with self.assertRaises(R.InvalidTransition) as ctx:
            self.svc.mark_paid(claim_id)
        self.assertIn("only an APPROVED claim", str(ctx.exception))
        self.assertEqual(self.svc.get_claim(claim_id)["status"], R.WAITING)

    def test_unknown_claim_id(self):
        with self.assertRaises(R.NotFound):
            self.svc.approve(9999)


class TestRule4Budget(BaseCase):
    def test_approval_over_budget_warns_and_keeps_waiting(self):
        # Seed committed = HKD 330.50, remaining = HKD 4,669.50.
        self.assertEqual(self.svc.budget_summary()["remaining_cents"], 466_950)
        big = self.submit(code="M001", amount="4000.00", purpose="big approved spend")
        self.svc.approve(big)
        self.assertEqual(self.svc.budget_summary()["remaining_cents"], 66_950)

        over = self.submit(code="M002", amount="700.00", purpose="would exceed budget")
        with self.assertRaises(R.BudgetExceeded) as ctx:
            self.svc.approve(over)
        msg = str(ctx.exception)
        self.assertIn("WARNING", msg)
        self.assertIn("HKD 5,030.50", msg)      # 330.50 + 4000 + 700
        self.assertIn("HKD 30.50 over", msg)
        self.assertIn("stays WAITING", msg)
        self.assertIn("Remaining budget: HKD 669.50", msg)
        # The claim must still be WAITING and the budget untouched.
        self.assertEqual(self.svc.get_claim(over)["status"], R.WAITING)
        self.assertEqual(self.svc.budget_summary()["committed_cents"], 433_050)

    def test_approval_exactly_at_budget_is_allowed(self):
        # Fill the budget exactly: 5000.00 - 330.50 = 4669.50.
        exact = self.submit(code="M001", amount="4669.50", purpose="exact fill")
        self.svc.approve(exact)
        s = self.svc.budget_summary()
        self.assertEqual(s["committed_cents"], 500_000)
        self.assertEqual(s["remaining_cents"], 0)
        # One more cent is refused.
        one_cent = self.submit(code="M002", amount="0.01", purpose="one cent over")
        with self.assertRaises(R.BudgetExceeded):
            self.svc.approve(one_cent)
        self.assertEqual(self.svc.get_claim(one_cent)["status"], R.WAITING)

    def test_rejected_and_waiting_claims_do_not_consume_budget(self):
        before = self.svc.committed_cents()
        cid = self.submit(code="M001", amount="999.00", purpose="rejected spend")
        self.svc.reject(cid)
        self.assertEqual(self.svc.committed_cents(), before)


class TestAuditAndPersistence(BaseCase):
    def test_audit_trail_records_each_change_with_timestamp(self):
        claim_id = self.submit()
        self.svc.approve(claim_id)
        self.svc.mark_paid(claim_id)
        trail = self.svc.audit_trail(claim_id)
        self.assertEqual([(r["old_status"], r["new_status"]) for r in trail],
                         [(None, R.WAITING), (R.WAITING, R.APPROVED),
                          (R.APPROVED, R.PAID)])
        for row in trail:
            self.assertRegex(row["at"], r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")
            self.assertTrue(row["actor"])

    def test_data_survives_restart(self):
        claim_id = self.submit(code="M001", amount="77.70", purpose="persist me")
        self.svc.approve(claim_id)
        self.svc.close()

        self.svc = R.ReimbursementService(self.db)  # simulates a fresh start
        claim = self.svc.get_claim(claim_id)
        self.assertEqual(claim["status"], R.APPROVED)
        self.assertEqual(claim["amount_cents"], 7_770)
        self.assertEqual(claim["purpose"], "persist me")
        self.assertEqual(len(self.svc.audit_trail(claim_id)), 2)
        # And the budget still reflects the approval.
        self.assertEqual(self.svc.committed_cents(), 33_050 + 7_770)

    def test_database_is_real_sqlite_file(self):
        self.assertTrue(os.path.exists(self.db))
        conn = sqlite3.connect(self.db)
        tables = {r[0] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        conn.close()
        self.assertTrue({"members", "claims", "audit", "meta"} <= tables)


class TestCliSmoke(unittest.TestCase):
    """Drives the real menu-driven CLI with piped stdin."""

    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="reimb_cli_")
        self.db = os.path.join(self.tmpdir, "cli.db")

    def tearDown(self):
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def run_cli(self, stdin_text):
        proc = subprocess.run(
            [sys.executable, os.path.join(HERE, "reimbursement.py"), "--db", self.db],
            input=stdin_text, capture_output=True, text=True, timeout=60,
        )
        return proc

    def test_member_sees_own_claims_and_submits(self):
        proc = self.run_cli("M001\n2\n1\n55.50\nRefreshments\n2026-09-15\n"
                            "MOCK: tea for meeting\n3\nQ\n")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = proc.stdout
        self.assertIn("MOCK: printing society posters", out)
        self.assertIn("WAITING", out)
        self.assertNotIn("MOCK: HDMI cable", out)  # Ben's claim, not Alice's
        self.assertIn("claim #6 submitted", out)

    def test_treasurer_sees_budget_and_over_budget_warning(self):
        # Claim #6 = 4,000 (approved), claim #7 = 700 (would exceed the budget).
        stdin_text = (
            "M001\n1\n4000\nEquipment\n2026-09-15\nMOCK: big spend\n3\n"
            "M002\n1\n700\nEquipment\n2026-09-15\nMOCK: over budget\n3\n"
            "T001\n2\n6\n2\n7\n7\nQ\n"
        )
        proc = self.run_cli(stdin_text)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = proc.stdout
        self.assertIn("claim #6 is now APPROVED", out)
        # Budget arithmetic for this run (integer cents, verified independently):
        #   seed committed 33,050 + claim #6 400,000 = 433,050 -> HKD 4,330.50
        #   remaining 500,000 - 433,050 = 66,950 -> HKD 669.50
        #   claim #7 would make 503,050 -> HKD 5,030.50, i.e. HKD 30.50 over.
        # HKD 4,669.50 is the *pre-approval* remaining figure and is never
        # printed in this run, so it must not be asserted here.
        self.assertRegex(out, r"Approved \+ paid\s*:\s*HKD 4,330\.50")
        self.assertRegex(out, r"Remaining\s*:\s*HKD 669\.50")
        self.assertNotIn("HKD 4,669.50", out)
        self.assertIn("WARNING", out)
        self.assertIn("HKD 5,030.50", out)   # 330.50 + 4,000 + 700
        self.assertIn("HKD 30.50 over", out)
        self.assertIn("stays WAITING", out)

    def test_restart_keeps_data(self):
        self.run_cli("M001\n1\n12.00\nStationery\n2026-09-15\nMOCK: restart check\n3\nQ\n")
        proc = self.run_cli("M001\n2\n3\nQ\n")
        self.assertIn("MOCK: restart check", proc.stdout)
        self.assertIn("WAITING", proc.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
