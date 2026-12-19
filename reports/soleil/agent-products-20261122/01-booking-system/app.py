"""
Meeting Room Booking System + Manager Dashboard
================================================
A self-contained Flask + SQLite web app for a small team.

Features
--------
Core booking
  * Configurable room list (seeded with sensible defaults; add rooms via the UI/API).
  * Check availability for a room/date/time.
  * Create a booking.
  * Cancel a booking (record is marked 'cancelled', never deleted, so the room
    becomes available again and history is preserved).
  * Double-booking prevention: overlapping confirmed bookings for the same room
    are rejected.

Manager dashboard
  * For a selected date range, computed live from the booking records:
      - how often each room is booked
      - total time reserved per room
      - busiest days (weekday distribution) and busiest times (hour of day)
      - how often bookings are cancelled
  * Rendered as simple, dependency-free bar charts plus short text summaries.

Run:  python app.py   (then open http://127.0.0.1:5000)
See README.md for full instructions and documented assumptions.
"""

import datetime as dt
import os
import random
import sqlite3

from flask import Flask, g, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("BOOKING_DB", os.path.join(BASE_DIR, "bookings.db"))

# Release version identifier. Keep in sync with the VERSION file and
# RELEASE_NOTES.md. Exposed at GET /api/version.
__version__ = "1.0.0"

TS_FMT = "%Y-%m-%d %H:%M"
DATE_FMT = "%Y-%m-%d"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

# Default room list. The room list is configurable: edit these, add rooms in the
# UI, or insert rows into the `rooms` table. (Documented assumption: the
# requester did not specify room count/names, so these defaults are used.)
DEFAULT_ROOMS = [
    ("Aurora", 8, "Level 3 - East"),
    ("Borealis", 4, "Level 3 - West"),
    ("Cascade", 12, "Level 5 - North"),
    ("Dune", 6, "Level 5 - South"),
    ("Everest", 20, "Level 7 - Boardroom"),
]

app = Flask(__name__)


# --------------------------------------------------------------------------- #
# Database helpers
# --------------------------------------------------------------------------- #
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    db = get_db()
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS rooms (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            name     TEXT NOT NULL UNIQUE,
            capacity INTEGER NOT NULL DEFAULT 0,
            location TEXT NOT NULL DEFAULT '',
            active   INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS bookings (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            room_id      INTEGER NOT NULL REFERENCES rooms(id),
            title        TEXT NOT NULL,
            booker       TEXT NOT NULL,
            start_ts     TEXT NOT NULL,   -- 'YYYY-MM-DD HH:MM'
            end_ts       TEXT NOT NULL,   -- 'YYYY-MM-DD HH:MM'
            status       TEXT NOT NULL DEFAULT 'confirmed',  -- 'confirmed' | 'cancelled'
            created_at   TEXT NOT NULL,
            cancelled_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_bookings_room_time
            ON bookings(room_id, start_ts, end_ts);
        """
    )
    db.commit()

    if db.execute("SELECT COUNT(*) AS c FROM rooms").fetchone()["c"] == 0:
        for name, cap, loc in DEFAULT_ROOMS:
            db.execute(
                "INSERT INTO rooms(name, capacity, location) VALUES (?,?,?)",
                (name, cap, loc),
            )
        db.commit()

    if db.execute("SELECT COUNT(*) AS c FROM bookings").fetchone()["c"] == 0:
        seed_demo_data(db)


def seed_demo_data(db):
    """Populate ~30 days of realistic demo bookings so the dashboard is
    meaningful on first run. Deterministic (fixed seed) for reproducibility."""
    rnd = random.Random(42)
    rooms = db.execute("SELECT id, name FROM rooms ORDER BY id").fetchall()
    if not rooms:
        return

    # Weight some rooms as busier than others so the dashboard shows contrast.
    weights = [5, 3, 4, 1, 2][: len(rooms)]
    if len(weights) < len(rooms):
        weights += [2] * (len(rooms) - len(weights))
    room_ids = [r["id"] for r in rooms]

    titles = [
        "Standup", "Sprint planning", "1:1", "Design review", "Client call",
        "Retrospective", "Interview", "Budget review", "Roadmap sync",
        "All-hands prep", "Vendor demo", "Training",
    ]
    bookers = ["alice", "bob", "carol", "dave", "erin", "frank", "grace"]

    today = dt.date.today()
    now = dt.datetime.now()
    for day_offset in range(30, -1, -1):
        day = today - dt.timedelta(days=day_offset)
        if day.weekday() >= 5:  # lighter weekend usage
            n = rnd.randint(0, 2)
        else:
            n = rnd.randint(2, 6)
        for _ in range(n):
            room_id = rnd.choices(room_ids, weights=weights, k=1)[0]
            hour = rnd.randint(8, 16)
            minute = rnd.choice([0, 0, 30])
            start = dt.datetime(day.year, day.month, day.day, hour, minute)
            duration = rnd.choice([30, 30, 60, 60, 60, 90])
            end = start + dt.timedelta(minutes=duration)
            if end.date() != start.date():
                continue
            # Skip if it would overlap an already-seeded confirmed booking.
            conflict = db.execute(
                "SELECT 1 FROM bookings WHERE room_id=? AND status='confirmed' "
                "AND start_ts < ? AND end_ts > ?",
                (room_id, end.strftime(TS_FMT), start.strftime(TS_FMT)),
            ).fetchone()
            if conflict:
                continue
            status = "cancelled" if rnd.random() < 0.12 else "confirmed"
            cancelled_at = (
                (start - dt.timedelta(hours=rnd.randint(1, 48))).strftime(TS_FMT)
                if status == "cancelled"
                else None
            )
            db.execute(
                "INSERT INTO bookings(room_id, title, booker, start_ts, end_ts, "
                "status, created_at, cancelled_at) VALUES (?,?,?,?,?,?,?,?)",
                (
                    room_id,
                    rnd.choice(titles),
                    rnd.choice(bookers),
                    start.strftime(TS_FMT),
                    end.strftime(TS_FMT),
                    status,
                    (start - dt.timedelta(days=rnd.randint(1, 7))).strftime(TS_FMT),
                    cancelled_at,
                ),
            )
    db.commit()


# --------------------------------------------------------------------------- #
# Domain helpers
# --------------------------------------------------------------------------- #
def minutes_between(start_ts, end_ts):
    a = dt.datetime.strptime(start_ts, TS_FMT)
    b = dt.datetime.strptime(end_ts, TS_FMT)
    return int((b - a).total_seconds() // 60)


def parse_slot(date_str, start_str, end_str):
    """Validate and combine date + times into (start_ts, end_ts).
    Raises ValueError with a human-readable message on bad input."""
    try:
        day = dt.datetime.strptime(date_str, DATE_FMT).date()
    except (TypeError, ValueError):
        raise ValueError("Invalid date; expected YYYY-MM-DD.")
    try:
        start_t = dt.datetime.strptime(start_str, "%H:%M").time()
        end_t = dt.datetime.strptime(end_str, "%H:%M").time()
    except (TypeError, ValueError):
        raise ValueError("Invalid time; expected HH:MM (24-hour).")
    start = dt.datetime.combine(day, start_t)
    end = dt.datetime.combine(day, end_t)
    if end <= start:
        raise ValueError("End time must be after start time (same-day bookings only).")
    return start.strftime(TS_FMT), end.strftime(TS_FMT)


def find_conflicts(db, room_id, start_ts, end_ts, exclude_id=None):
    """Return confirmed bookings for the room that overlap [start_ts, end_ts)."""
    sql = (
        "SELECT b.*, r.name AS room_name FROM bookings b "
        "JOIN rooms r ON r.id = b.room_id "
        "WHERE b.room_id = ? AND b.status = 'confirmed' "
        "AND b.start_ts < ? AND b.end_ts > ?"
    )
    params = [room_id, end_ts, start_ts]
    if exclude_id is not None:
        sql += " AND b.id != ?"
        params.append(exclude_id)
    return db.execute(sql, params).fetchall()


# --------------------------------------------------------------------------- #
# Pages
# --------------------------------------------------------------------------- #
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/dashboard")
def dashboard_page():
    return render_template("dashboard.html")


@app.route("/api/version")
def api_version():
    return jsonify({"name": "meeting-room-booking", "version": __version__})


# --------------------------------------------------------------------------- #
# API: rooms
# --------------------------------------------------------------------------- #
@app.route("/api/rooms", methods=["GET"])
def api_rooms():
    db = get_db()
    rows = db.execute(
        "SELECT id, name, capacity, location, active FROM rooms "
        "WHERE active = 1 ORDER BY name"
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/rooms", methods=["POST"])
def api_add_room():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify({"error": "Room name is required."}), 400
    try:
        capacity = int(data.get("capacity") or 0)
    except (TypeError, ValueError):
        return jsonify({"error": "Capacity must be a number."}), 400
    location = (data.get("location") or "").strip()
    db = get_db()
    try:
        cur = db.execute(
            "INSERT INTO rooms(name, capacity, location) VALUES (?,?,?)",
            (name, capacity, location),
        )
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"A room named '{name}' already exists."}), 409
    return jsonify({"id": cur.lastrowid, "name": name, "capacity": capacity,
                    "location": location, "active": 1}), 201


# --------------------------------------------------------------------------- #
# API: availability
# --------------------------------------------------------------------------- #
@app.route("/api/availability", methods=["GET"])
def api_availability():
    date_str = request.args.get("date", "")
    start_str = request.args.get("start", "")
    end_str = request.args.get("end", "")
    try:
        start_ts, end_ts = parse_slot(date_str, start_str, end_str)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    db = get_db()
    rooms = db.execute(
        "SELECT id, name, capacity, location FROM rooms WHERE active = 1 ORDER BY name"
    ).fetchall()
    result = []
    for room in rooms:
        conflicts = find_conflicts(db, room["id"], start_ts, end_ts)
        result.append({
            "room_id": room["id"],
            "room": room["name"],
            "capacity": room["capacity"],
            "location": room["location"],
            "available": len(conflicts) == 0,
            "conflicts": [
                {"id": c["id"], "title": c["title"], "booker": c["booker"],
                 "start_ts": c["start_ts"], "end_ts": c["end_ts"]}
                for c in conflicts
            ],
        })
    return jsonify({"date": date_str, "start": start_str, "end": end_str,
                    "rooms": result})


# --------------------------------------------------------------------------- #
# API: bookings
# --------------------------------------------------------------------------- #
@app.route("/api/bookings", methods=["GET"])
def api_list_bookings():
    db = get_db()
    date_str = request.args.get("date")
    sql = (
        "SELECT b.*, r.name AS room_name FROM bookings b "
        "JOIN rooms r ON r.id = b.room_id"
    )
    params = []
    if date_str:
        try:
            dt.datetime.strptime(date_str, DATE_FMT)
        except ValueError:
            return jsonify({"error": "Invalid date; expected YYYY-MM-DD."}), 400
        sql += " WHERE date(b.start_ts) = ?"
        params.append(date_str)
    sql += " ORDER BY b.start_ts"
    rows = db.execute(sql, params).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/bookings", methods=["POST"])
def api_create_booking():
    data = request.get_json(silent=True) or {}
    room_id = data.get("room_id")
    title = (data.get("title") or "").strip()
    booker = (data.get("booker") or "").strip()
    if not room_id:
        return jsonify({"error": "Please choose a room."}), 400
    if not title:
        return jsonify({"error": "Please provide a meeting title."}), 400
    if not booker:
        return jsonify({"error": "Please provide your name."}), 400
    try:
        start_ts, end_ts = parse_slot(
            data.get("date", ""), data.get("start", ""), data.get("end", "")
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    db = get_db()
    room = db.execute(
        "SELECT id, name FROM rooms WHERE id = ? AND active = 1", (room_id,)
    ).fetchone()
    if room is None:
        return jsonify({"error": "Unknown or inactive room."}), 404

    conflicts = find_conflicts(db, room_id, start_ts, end_ts)
    if conflicts:
        return jsonify({
            "error": f"Double booking: {room['name']} is already booked for an "
                     f"overlapping time.",
            "conflicts": [
                {"id": c["id"], "title": c["title"], "booker": c["booker"],
                 "start_ts": c["start_ts"], "end_ts": c["end_ts"]}
                for c in conflicts
            ],
        }), 409

    cur = db.execute(
        "INSERT INTO bookings(room_id, title, booker, start_ts, end_ts, status, "
        "created_at) VALUES (?,?,?,?,?, 'confirmed', ?)",
        (room_id, title, booker, start_ts, end_ts, dt.datetime.now().strftime(TS_FMT)),
    )
    db.commit()
    row = db.execute(
        "SELECT b.*, r.name AS room_name FROM bookings b JOIN rooms r ON r.id=b.room_id "
        "WHERE b.id = ?", (cur.lastrowid,)
    ).fetchone()
    return jsonify(dict(row)), 201


@app.route("/api/bookings/<int:booking_id>/cancel", methods=["POST"])
def api_cancel_booking(booking_id):
    db = get_db()
    row = db.execute("SELECT * FROM bookings WHERE id = ?", (booking_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Booking not found."}), 404
    if row["status"] == "cancelled":
        return jsonify({"error": "Booking is already cancelled."}), 409
    db.execute(
        "UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?",
        (dt.datetime.now().strftime(TS_FMT), booking_id),
    )
    db.commit()
    updated = db.execute(
        "SELECT b.*, r.name AS room_name FROM bookings b JOIN rooms r ON r.id=b.room_id "
        "WHERE b.id = ?", (booking_id,)
    ).fetchone()
    return jsonify(dict(updated))


# --------------------------------------------------------------------------- #
# API: dashboard metrics (computed from booking records)
# --------------------------------------------------------------------------- #
def compute_dashboard(db, start_date, end_date):
    rows = db.execute(
        "SELECT b.id, b.room_id, b.start_ts, b.end_ts, b.status, r.name AS room_name "
        "FROM bookings b JOIN rooms r ON r.id = b.room_id "
        "WHERE date(b.start_ts) >= ? AND date(b.start_ts) <= ?",
        (start_date, end_date),
    ).fetchall()

    rooms = db.execute(
        "SELECT id, name FROM rooms WHERE active = 1 ORDER BY name"
    ).fetchall()
    per_room = {
        r["id"]: {"room_id": r["id"], "room": r["name"], "bookings": 0,
                  "reserved_minutes": 0, "cancellations": 0}
        for r in rooms
    }
    weekday_counts = {d: 0 for d in WEEKDAYS}
    hour_counts = {h: 0 for h in range(24)}
    total_confirmed = total_cancelled = total_minutes = 0

    for b in rows:
        pr = per_room.get(b["room_id"])
        if pr is None:  # room deactivated but still has records in range
            pr = {"room_id": b["room_id"], "room": b["room_name"], "bookings": 0,
                  "reserved_minutes": 0, "cancellations": 0}
            per_room[b["room_id"]] = pr
        if b["status"] == "confirmed":
            dur = minutes_between(b["start_ts"], b["end_ts"])
            pr["bookings"] += 1
            pr["reserved_minutes"] += dur
            total_confirmed += 1
            total_minutes += dur
            wd = dt.datetime.strptime(b["start_ts"], TS_FMT).weekday()
            weekday_counts[WEEKDAYS[wd]] += 1
            hour_counts[int(b["start_ts"][11:13])] += 1
        elif b["status"] == "cancelled":
            pr["cancellations"] += 1
            total_cancelled += 1

    per_room_list = sorted(per_room.values(), key=lambda x: x["room"])
    for pr in per_room_list:
        pr["reserved_hours"] = round(pr["reserved_minutes"] / 60.0, 2)

    busiest_days = [{"day": d, "bookings": weekday_counts[d]} for d in WEEKDAYS]
    busiest_times = [
        {"hour": h, "label": f"{h:02d}:00", "bookings": hour_counts[h]}
        for h in range(24)
    ]

    # ---- text summaries -------------------------------------------------- #
    summaries = []
    if total_confirmed == 0 and total_cancelled == 0:
        summaries.append(
            "No bookings were recorded in the selected date range. "
            "Try widening the range or add bookings first."
        )
    else:
        used = [p for p in per_room_list if p["bookings"] > 0]
        if used:
            most = max(used, key=lambda p: (p["bookings"], p["reserved_minutes"]))
            least = min(used, key=lambda p: (p["bookings"], p["reserved_minutes"]))
            summaries.append(
                f"Most used room: {most['room']} with {most['bookings']} booking(s) "
                f"and {most['reserved_hours']} h reserved."
            )
            if least["room"] != most["room"]:
                summaries.append(
                    f"Least used room: {least['room']} with {least['bookings']} "
                    f"booking(s) and {least['reserved_hours']} h reserved — a "
                    f"candidate to reallocate if demand is low."
                )
        unused = [p["room"] for p in per_room_list if p["bookings"] == 0]
        if unused:
            summaries.append(
                "No confirmed bookings in range for: " + ", ".join(unused) + "."
            )
        top_day = max(busiest_days, key=lambda x: x["bookings"])
        if top_day["bookings"] > 0:
            summaries.append(
                f"Busiest day: {top_day['day']} ({top_day['bookings']} booking(s))."
            )
        top_hour = max(busiest_times, key=lambda x: x["bookings"])
        if top_hour["bookings"] > 0:
            summaries.append(
                f"Busiest start time: {top_hour['label']} "
                f"({top_hour['bookings']} booking(s))."
            )
        total_all = total_confirmed + total_cancelled
        rate = (total_cancelled / total_all * 100.0) if total_all else 0.0
        summaries.append(
            f"Cancellations: {total_cancelled} of {total_all} booking(s) "
            f"({rate:.0f}%)."
        )

    return {
        "range": {"start": start_date, "end": end_date},
        "totals": {
            "confirmed_bookings": total_confirmed,
            "cancelled_bookings": total_cancelled,
            "reserved_minutes": total_minutes,
            "reserved_hours": round(total_minutes / 60.0, 2),
        },
        "per_room": per_room_list,
        "busiest_days": busiest_days,
        "busiest_times": busiest_times,
        "summaries": summaries,
    }


@app.route("/api/dashboard", methods=["GET"])
def api_dashboard():
    today = dt.date.today()
    default_start = (today - dt.timedelta(days=29)).strftime(DATE_FMT)
    default_end = today.strftime(DATE_FMT)
    start_date = request.args.get("start", default_start)
    end_date = request.args.get("end", default_end)
    try:
        s = dt.datetime.strptime(start_date, DATE_FMT).date()
        e = dt.datetime.strptime(end_date, DATE_FMT).date()
    except ValueError:
        return jsonify({"error": "Invalid date; expected YYYY-MM-DD."}), 400
    if e < s:
        return jsonify({"error": "End date must be on or after start date."}), 400
    db = get_db()
    return jsonify(compute_dashboard(db, start_date, end_date))


# --------------------------------------------------------------------------- #
# Entry point
# --------------------------------------------------------------------------- #
with app.app_context():
    init_db()


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    print(f"Meeting Room Booking System running on http://{host}:{port}")
    print(f"Database: {DB_PATH}")
    app.run(host=host, port=port, debug=False)
