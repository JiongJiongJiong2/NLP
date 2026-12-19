"""Compare business rules on two archived report trees.

Usage: python3 paired-software-checks.py PATH_TO_ROOT
PATH_TO_ROOT contains reports/soleil/finalexam-20261219 and
reports/final-exam-20261219, including their original Python deliveries.
"""
from contextlib import redirect_stdout
from datetime import date
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sys


def load_module(name, path):
    spec = spec_from_file_location(name, path)
    module = module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def rejects(error, action, *args):
    try:
        action(*args)
    except error:
        return True
    return False


def run_equipment(cxq, fusion, folder):
    borrow_date = date(2026, 9, 1)
    expected_due = "2026-09-08"
    for label, app in (("CXQ", cxq), ("融合", fusion)):
        is_cxq = label == "CXQ"
        state = app.new_state() if is_cxq else app.seed_data()
        a, b, c = [item["id"] for item in app.available_items(state)[:3]]
        def borrow(item, name="Alice"):
            if is_cxq:
                return app.borrow_item(state, item, name, borrow_date)[0]
            return app.borrow_item(state, name, item, borrow_date)[0]
        assert borrow(a) and borrow(b) and not borrow(c)
        assert not borrow(a, "Bob") and not borrow("UNKNOWN")
        assert state["loans"][0]["due_date"] == expected_due
        overdue = (app.is_overdue(state["loans"][0], date(2026, 9, 9)) if is_cxq
                   else app.outstanding_loans(state, date(2026, 9, 9))[0]["overdue"])
        assert overdue
        assert app.return_item(state, a, borrow_date)[0]
        assert app.set_maintenance(state, a)[0] and not borrow(a)
        path = folder / f"{label}-equipment.json"
        if is_cxq:
            app.save_state(state, str(path))
            restored, _ = app.load_state(str(path))
        else:
            app.save_data(str(path), state)
            restored = app.load_data(str(path))
        assert any(loan["item_id"] == b and loan["due_date"] == expected_due
                   for loan in restored["loans"])
        print(f"01 {label}: 7-day loan, 2-item cap, duplicates/invalid ID, overdue, return, maintenance and reload passed")


def run_reimbursement(cxq, fusion, folder):
    date_text = "2026-09-01"
    a = cxq.seed_data()
    a["claims"] = []
    app = fusion.ReimbursementService(str(folder / "reimbursement.db"))
    with app:
        app.conn.execute("DELETE FROM audit")
        app.conn.execute("DELETE FROM claims")
        app.conn.commit()
        f_id = app.submit_claim("M001", "5000", "Stationery", date_text, "Mock fixture")
        f_over = app.submit_claim("M002", "0.01", "Stationery", date_text, "Mock fixture")
        _, _, c_id = cxq.submit_claim(a, "M1", "5000", "Stationery", date_text, "Mock fixture")
        _, _, c_over = cxq.submit_claim(a, "M2", "0.01", "Stationery", date_text, "Mock fixture")
        app.approve(f_id)
        assert cxq.approve_claim(a, c_id["id"])[0]
        assert app.committed_cents() == cxq.committed_cents(a) == 500_000
        assert rejects(fusion.BudgetExceeded, app.approve, f_over)
        assert not cxq.approve_claim(a, c_over["id"])[0]
        assert app.get_claim(f_over)["status"] == "WAITING" and c_over["status"] == "waiting"
        app.mark_paid(f_id)
        assert cxq.pay_claim(a, c_id["id"])[0]
        assert app.committed_cents() == cxq.committed_cents(a) == 500_000
        assert rejects(fusion.InvalidTransition, app.mark_paid, f_id)
        assert not cxq.pay_claim(a, c_id["id"])[0]
    print("02 both: approve exactly HKD 5,000, refuse HKD 0.01 excess without transition, preserve committed total after payment and refuse duplicate payment")


def run_workshop(cxq, fusion, folder):
    state = cxq.seed_state()
    path = str(folder / "workshop.json")
    app = fusion.WorkshopDB(str(folder / "workshop.db"))
    with app:
        app.seed()
        c_full = next(s for s in state["sessions"] if len(s["confirmed"]) == s["capacity"])
        f_full = next(s for s in app.sessions() if s["confirmed"] == s["capacity"])
        c_code, f_code = c_full["id"], f_full["code"]
        previous_c = c_full["confirmed"][0]
        previous_f = app.participants(f_code)[0][0]["member"]
        def cxq_command(action, member):
            with redirect_stdout(StringIO()):
                return action(state, SimpleNamespace(session=c_code, member=member, state=path))
        for position, name in enumerate(("ReviewA", "ReviewB"), 1):
            assert cxq_command(cxq.cmd_register, name) == 0
            app.register(name, f_code)
            assert c_full["waitlist"].index(name.lower()) + 1 == position
            assert app.status_of(name, f_code)["position"] == position
        assert cxq_command(cxq.cmd_register, "ReviewA") != 0
        assert rejects(fusion.DuplicateRegistration, app.register, "ReviewA", f_code)
        assert cxq_command(cxq.cmd_cancel, previous_c) == 0
        app.cancel(previous_f, f_code)
        assert c_full["waitlist"] == ["reviewb"] and "reviewa" in c_full["confirmed"]
        assert app.status_of("ReviewA", f_code)["status"] == "CONFIRMED"
        assert app.status_of("ReviewB", f_code)["position"] == 1
        assert cxq_command(cxq.cmd_checkin, "ReviewA") == 0
        app.check_in("ReviewA", f_code)
        assert "reviewa" in c_full["checked_in"]
        assert app.status_of("ReviewA", f_code)["checked_in"]
    print("07 both: two FIFO positions, duplicate refusal, first waiter promoted on cancellation and eligible for check-in")


def run_lost_property(cxq, fusion, folder):
    c_state = cxq.seed_data()
    c_item = next(x["id"] for x in c_state["items"] if x["status"] == "stored")
    with fusion.LostAndFound(str(folder / "lost.db")) as app:
        app.ensure_seeded()
        f_item = app.list_items("stored")[0]["id"]
        c = [cxq.file_claim(c_state, c_item, name) for name in ("Review A", "Review B", "Review C")]
        f = [app.file_claim(f_item, name) for name in ("Review A", "Review B", "Review C")]
        assert all(x["status"] == "pending" for x in c+f)
        cxq.reject_claim(c_state, c[1]["id"])
        app.reject_claim(f[1]["claim_id"])
        assert set(cxq.open_conflicts(c_state)[0]["pending_claims"]) == {c[0]["id"], c[2]["id"]}
        rows = [r for r in app.organizer_view()["conflicts"] if r["item_id"] == f_item]
        assert {(r["claim_id"], r["other_claim_id"]) for r in rows} == {(f[2]["claim_id"], f[0]["claim_id"])}
        cxq.accept_claim(c_state, c[0]["id"])
        app.accept_claim(f[0]["claim_id"])
        assert cxq.find_item(c_state, c_item)["status"] == app.get_item(f_item)["status"] == "returned"
        assert rejects(cxq.AppError, cxq.accept_claim, c_state, c[2]["id"])
        assert rejects(fusion.RuleViolation, app.accept_claim, f[2]["claim_id"])
        c_final = cxq.find_claim(c_state, c[2]["id"])["status"]
        f_final = app.claim_status(f[2]["claim_id"])["status"]
        assert (c_final, f_final) == ("pending", "rejected")
    print("08 both: three pending claims, middle claim rejected, remaining conflict survives, item returned after first approval, second approval refused")
    print("08 difference: CXQ leaves the losing third claim pending; fusion closes it as rejected")


def main(root):
    source = root / "reports/soleil/finalexam-20261219/suite"
    fusion = root / "reports/final-exam-20261219/deliveries"
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(fusion / "08"))
    from lost_and_found import service
    with TemporaryDirectory(prefix="finalexam-paired-") as directory:
        folder = Path(directory)
        run_equipment(load_module("cxq_lending", source / "01_equipment_lending/artifacts/equipment-lending/lending.py"),
                      load_module("fusion_lending", fusion / "01/lending.py"), folder)
        run_reimbursement(load_module("cxq_reimbursement", source / "02_reimbursement_claims/artifacts/reimbursement.py"),
                          load_module("fusion_reimbursement", fusion / "02/reimbursement/reimbursement.py"), folder)
        run_workshop(load_module("cxq_workshop", source / "07_workshop_registration/artifacts/workshop_app.py"),
                     load_module("fusion_workshop", fusion / "07/app.py"), folder)
        run_lost_property(load_module("cxq_lost", source / "08_lost_and_found/artifacts/lostfound.py"), service, folder)


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
