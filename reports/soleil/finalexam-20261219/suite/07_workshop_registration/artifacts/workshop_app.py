#!/usr/bin/env python3
"""Workshop registration - a small offline CLI for a student society.

Python 3 standard library only (argparse, json, os, sys, tempfile).
No network access, no third-party packages, no external services.

All state lives in one JSON file (default: state.json next to this script).
The file is reloaded on every start, so records survive a restart.
Mock data is seeded ONLY when the state file does not exist yet.

Member identity: a member is identified by their name string, compared
case-insensitively and trimmed of surrounding spaces ("Alice" == "alice").
There is no password or login; this is a local, single-machine tool.
"""

import argparse
import json
import os
import sys
import tempfile

DEFAULT_STATE_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "state.json"
)


# --------------------------------------------------------------------------
# State handling
# --------------------------------------------------------------------------
def seed_state():
    """Three clearly labelled mock sessions; S1 is seeded already full."""
    return {
        "version": 1,
        "sessions": [
            {
                "id": "S1",
                "title": "Python Basics (mock)",
                "capacity": 3,
                "confirmed": ["alice", "ben", "chloe"],
                "waitlist": [],
                "checked_in": [],
            },
            {
                "id": "S2",
                "title": "Public Speaking (mock)",
                "capacity": 4,
                "confirmed": ["dana"],
                "waitlist": [],
                "checked_in": [],
            },
            {
                "id": "S3",
                "title": "Resume Writing (mock)",
                "capacity": 2,
                "confirmed": [],
                "waitlist": [],
                "checked_in": [],
            },
        ],
    }


def load_state(path):
    """Load state from disk, seeding mock data only if the file is absent."""
    if not os.path.exists(path):
        state = seed_state()
        save_state(path, state)
        print(
            "note: no state file at %s - seeded mock data." % path,
            file=sys.stderr,
        )
        return state
    with open(path, "r", encoding="utf-8") as fh:
        state = json.load(fh)
    if not isinstance(state, dict) or not isinstance(state.get("sessions"), list):
        raise SystemExit(
            "error: %s is not a valid workshop state file." % path
        )
    return state


def save_state(path, state):
    """Write state atomically so a crash cannot leave a half-written file."""
    directory = os.path.dirname(os.path.abspath(path)) or "."
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".workshop-", suffix=".json", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(state, fh, indent=2)
            fh.write("\n")
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def member_key(name):
    """Normalise a member name; names are the identity in this local tool."""
    return (name or "").strip().lower()


def find_session(state, session_id):
    wanted = (session_id or "").strip().lower()
    for session in state["sessions"]:
        if session["id"].lower() == wanted:
            return session
    return None


def fail(message):
    print("ERROR: " + message)
    return 1


def session_header(session):
    return "%s - %s [%d/%d confirmed, %d waiting]" % (
        session["id"],
        session["title"],
        len(session["confirmed"]),
        session["capacity"],
        len(session["waitlist"]),
    )


# --------------------------------------------------------------------------
# Member commands
# --------------------------------------------------------------------------
def cmd_sessions(state, args):
    print("Sessions (member view):")
    for session in state["sessions"]:
        confirmed = len(session["confirmed"])
        waiting = len(session["waitlist"])
        flag = "  [FULL]" if confirmed >= session["capacity"] else ""
        print(
            "  %-3s %-28s %d/%d confirmed, %d waiting%s"
            % (
                session["id"],
                session["title"],
                confirmed,
                session["capacity"],
                waiting,
                flag,
            )
        )
    return 0


def cmd_register(state, args):
    session = find_session(state, args.session)
    if session is None:
        return fail("unknown session %r (run: sessions)" % args.session)
    member = member_key(args.member)
    if not member:
        return fail("member name must not be empty")

    # Rule 2: no duplicate registration for the same session.
    if member in session["confirmed"]:
        return fail(
            "%s is already registered for %s with a confirmed place."
            % (member, session["id"])
        )
    if member in session["waitlist"]:
        return fail(
            "%s is already on the waiting list for %s (position %d)."
            % (member, session["id"], session["waitlist"].index(member) + 1)
        )

    # Rule 3: full session -> append to the waiting list (FIFO).
    if len(session["confirmed"]) < session["capacity"]:
        session["confirmed"].append(member)
        save_state(args.state, state)
        print(
            "OK: %s registered for %s - CONFIRMED place (%d/%d)."
            % (member, session["id"], len(session["confirmed"]), session["capacity"])
        )
    else:
        session["waitlist"].append(member)
        save_state(args.state, state)
        print(
            "OK: %s registered for %s - session FULL, added to WAITING LIST at position %d."
            % (member, session["id"], len(session["waitlist"]))
        )
    return 0


def cmd_cancel(state, args):
    session = find_session(state, args.session)
    if session is None:
        return fail("unknown session %r (run: sessions)" % args.session)
    member = member_key(args.member)
    if not member:
        return fail("member name must not be empty")

    if member in session["confirmed"]:
        session["confirmed"].remove(member)
        if member in session["checked_in"]:
            session["checked_in"].remove(member)
        print(
            "OK: %s cancelled their confirmed place in %s."
            % (member, session["id"])
        )
        # Rule 3: earliest waiting member is confirmed automatically.
        if session["waitlist"]:
            promoted = session["waitlist"].pop(0)
            session["confirmed"].append(promoted)
            save_state(args.state, state)
            print(
                "PROMOTED: %s moved from the waiting list to a CONFIRMED place in %s (%d/%d)."
                % (
                    promoted,
                    session["id"],
                    len(session["confirmed"]),
                    session["capacity"],
                )
            )
        else:
            save_state(args.state, state)
            print("No waiting list for %s; the place is now free." % session["id"])
        return 0

    if member in session["waitlist"]:
        position = session["waitlist"].index(member) + 1
        session["waitlist"].remove(member)
        save_state(args.state, state)
        print(
            "OK: %s removed from the waiting list for %s (was position %d)."
            % (member, session["id"], position)
        )
        return 0

    return fail("%s has no registration for %s." % (member, session["id"]))


def cmd_status(state, args):
    member = member_key(args.member)
    if not member:
        return fail("member name must not be empty")

    rows = []
    for session in state["sessions"]:
        if member in session["confirmed"]:
            rows.append((session, "CONFIRMED"))
        elif member in session["waitlist"]:
            rows.append(
                (
                    session,
                    "WAITING LIST position %d"
                    % (session["waitlist"].index(member) + 1),
                )
            )

    if not rows:
        print("Status for %s: no registrations." % member)
        return 0

    print("Status for %s:" % member)
    for session, label in rows:
        print("  %-3s %-28s %s" % (session["id"], session["title"], label))
    return 0


# --------------------------------------------------------------------------
# Organizer commands
# --------------------------------------------------------------------------
def cmd_participants(state, args):
    session = find_session(state, args.session)
    if session is None:
        return fail("unknown session %r (run: sessions)" % args.session)

    print("Participants for " + session_header(session))
    print("Confirmed:")
    if not session["confirmed"]:
        print("  (none)")
    for index, member in enumerate(session["confirmed"], 1):
        mark = "  [checked in]" if member in session["checked_in"] else ""
        print("  %d. %s%s" % (index, member, mark))
    print("Waiting list:")
    if not session["waitlist"]:
        print("  (none)")
    for index, member in enumerate(session["waitlist"], 1):
        print("  %d. %s" % (index, member))
    return 0


def cmd_checkin(state, args):
    session = find_session(state, args.session)
    if session is None:
        return fail("unknown session %r (run: sessions)" % args.session)
    member = member_key(args.member)
    if not member:
        return fail("member name must not be empty")

    if member in session["checked_in"]:
        print(
            "OK: %s was already checked in for %s."
            % (member, session["id"])
        )
        return 0

    if member not in session["confirmed"]:
        if member in session["waitlist"]:
            return fail(
                "%s is on the waiting list for %s (position %d), not confirmed; cannot check in."
                % (member, session["id"], session["waitlist"].index(member) + 1)
            )
        return fail("%s is not registered for %s." % (member, session["id"]))

    session["checked_in"].append(member)
    save_state(args.state, state)
    print("OK: %s checked in for %s." % (member, session["id"]))
    return 0


# --------------------------------------------------------------------------
# CLI wiring
# --------------------------------------------------------------------------
def build_parser():
    parser = argparse.ArgumentParser(
        prog="workshop_app.py",
        description="Offline workshop registration (member + organizer).",
        epilog="State file defaults to state.json next to this script.",
    )
    parser.add_argument(
        "--state",
        default=DEFAULT_STATE_PATH,
        help="path to the JSON state file (default: %(default)s)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("sessions", help="member: list sessions and free places")

    p_reg = sub.add_parser("register", help="member: register for a session")
    p_reg.add_argument("session", help="session id, e.g. S1")
    p_reg.add_argument("member", help="member name")

    p_can = sub.add_parser("cancel", help="member: cancel a registration")
    p_can.add_argument("session", help="session id, e.g. S1")
    p_can.add_argument("member", help="member name")

    p_sta = sub.add_parser(
        "status", help="member: show confirmed / waiting-list places"
    )
    p_sta.add_argument("member", help="member name")

    p_par = sub.add_parser(
        "participants", help="organizer: participant list for a session"
    )
    p_par.add_argument("session", help="session id, e.g. S1")

    p_chk = sub.add_parser("checkin", help="organizer: check a participant in")
    p_chk.add_argument("session", help="session id, e.g. S1")
    p_chk.add_argument("member", help="member name")

    return parser


HANDLERS = {
    "sessions": cmd_sessions,
    "register": cmd_register,
    "cancel": cmd_cancel,
    "status": cmd_status,
    "participants": cmd_participants,
    "checkin": cmd_checkin,
}


def main(argv=None):
    args = build_parser().parse_args(argv)
    state = load_state(args.state)
    return HANDLERS[args.command](state, args)


if __name__ == "__main__":
    sys.exit(main())
