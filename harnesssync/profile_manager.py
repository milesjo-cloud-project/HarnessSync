"""Climber profiles, climbs, projects and sessions.

Every function that reads or changes a climber's data takes the signed-in
user's `user_id` and filters on it, so one account can never see or modify
another account's rows - even with a guessed record id.
"""

import re
import secrets
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa

from harnesssync.grades import grade_rank, SENT_STATUSES, GRADES_BY_DISCIPLINE, HIGH_POINTS
from harnesssync.states import normalize_state
from harnesssync.db_store import (get_db, rows, profiles, climbs, projects, sessions,
                                 feedback, waitlist, support_locks, notification_outbox, offline_devices, offline_receipts, password_accounts,
                                 project_tries)

DISPLAY_NAME_MAX = 30
ROUTE_MAX = 80
LOCATION_MAX = 80
NOTES_MAX = 500

# Nobody climbs for twelve hours straight. A session longer than this is a
# timer someone forgot to stop, so it's clamped rather than recorded as-is -
# otherwise one forgotten timer dominates the session history and the CSV.
MAX_SESSION_MIN = 12 * 60


def _clean(text, max_len):
    """Trim, collapse runs of whitespace, and cap length.

    The whitespace collapse is load-bearing, not cosmetic: a display name
    cleaned by this goes into the Subject header of the feedback email, and
    collapsing CR/LF is what stops someone adding their own headers (a Bcc,
    say) by putting a newline in their name. Keep \\s+ covering newlines.
    """
    return re.sub(r"\s+", " ", (text or "")).strip()[:max_len]


# ----------------- PROFILES -----------------
def get_profile(user_id):
    if not user_id:
        return None
    with get_db() as conn:
        found = rows(conn.execute(sa.select(profiles).where(profiles.c.user_id == user_id)))
    return found[0] if found else None


def display_name_taken(display_name, exclude_user_id=None):
    """Case-insensitive, so "Alex" and "alex" can't both be on the leaderboard."""
    query = sa.select(profiles.c.user_id).where(
        sa.func.lower(profiles.c.display_name) == _clean(display_name, DISPLAY_NAME_MAX).lower()
    )
    if exclude_user_id:
        query = query.where(profiles.c.user_id != exclude_user_id)
    with get_db() as conn:
        return conn.execute(query).first() is not None


def create_profile_if_missing(user_id, suggested_name=""):
    """Give a new account a climber name straight away, so signing up is one step.

    Uses the name Google or Apple suggested when it's free, otherwise
    "<name or Climber> 1234". The leaderboard stays off, so nobody sees the
    name until the climber opts in, and they can change it any time.
    Returns the profile's display name, or None if one already existed.
    """
    if get_profile(user_id) is not None:
        return None
    base = _clean(suggested_name, DISPLAY_NAME_MAX - 5) or "Climber"
    candidates = ([base] if base != "Climber" else []) + [
        f"{base} {secrets.randbelow(9000) + 1000}" for _ in range(10)]
    name = next((c for c in candidates if not display_name_taken(c)), f"Climber {secrets.token_hex(4)}")
    with get_db() as conn:
        if conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == user_id)).first():
            return None
    save_profile(user_id, name, False)
    return name


def save_profile(user_id, display_name, show_on_leaderboard=False):
    """Creates the profile on first sign-in, updates it afterwards."""
    display_name = _clean(display_name, DISPLAY_NAME_MAX)
    if not display_name:
        raise ValueError("Display name can't be empty.")
    with get_db() as conn:
        exists = conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == user_id)).first()
        if exists:
            conn.execute(
                profiles.update().where(profiles.c.user_id == user_id)
                .values(display_name=display_name, show_on_leaderboard=show_on_leaderboard)
            )
        else:
            conn.execute(profiles.insert().values(
                user_id=user_id,
                display_name=display_name,
                show_on_leaderboard=show_on_leaderboard,
                created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            ))


def delete_account(user_id):
    """Permanently removes the profile and every row belonging to it."""
    with get_db() as conn:
        for table in (climbs, projects, project_tries, sessions, feedback, waitlist, support_locks, notification_outbox, offline_devices, offline_receipts, password_accounts):
            conn.execute(table.delete().where(table.c.user_id == user_id))
        from harnesssync.db_store import app_ratings, app_sign_in_codes, goals, gym_members, sign_in_identities
        conn.execute(app_ratings.delete().where(app_ratings.c.user_id == user_id))
        conn.execute(app_sign_in_codes.delete().where(app_sign_in_codes.c.user_id == user_id))
        conn.execute(goals.delete().where(goals.c.user_id == user_id))
        conn.execute(gym_members.delete().where(gym_members.c.user_id == user_id))
        conn.execute(sign_in_identities.delete().where(sign_in_identities.c.user_id == user_id))
        conn.execute(profiles.delete().where(profiles.c.user_id == user_id))


def set_language(user_id, language):
    """Save only the authenticated account's supported display language."""
    from harnesssync.i18n import LANGUAGES
    if language not in LANGUAGES:
        raise ValueError("Unsupported language.")
    if not user_id:
        raise ValueError("Sign in before saving a language.")
    with get_db() as conn:
        conn.execute(profiles.update().where(profiles.c.user_id == user_id).values(language=language))


# ----------------- CLIMBS -----------------
def get_climbs(user_id, discipline=None):
    """A climber's logged climbs, newest first. Never returns other users' data."""
    if not user_id:
        return []
    query = sa.select(climbs).where(climbs.c.user_id == user_id)
    if discipline:
        query = query.where(climbs.c.discipline == discipline)
    query = query.order_by(climbs.c.date.desc(), climbs.c.id.desc())
    with get_db() as conn:
        return rows(conn.execute(query))


def get_logging_defaults(user_id, discipline=None):
    """Reuse the account's last saved send, never another climber's defaults."""
    if not user_id:
        return {}
    query = sa.select(climbs).where(climbs.c.user_id == user_id)
    if discipline:
        query = query.where(climbs.c.discipline == discipline)
    with get_db() as conn:
        found = conn.execute(query.order_by(climbs.c.id.desc()).limit(1)).mappings().first()
        return dict(found) if found else {}


def best_send(climb_list, discipline):
    """The hardest *sent* climb in a discipline from an already-loaded list, or None."""
    sends = [c for c in climb_list if c["discipline"] == discipline and c["status"] in SENT_STATUSES]
    return max(sends, key=lambda c: grade_rank(discipline, c["grade"]), default=None)


def best_climb(user_id, discipline):
    """The hardest *sent* climb for a climber in a discipline, or None."""
    if not user_id:
        return None
    with get_db() as conn:
        result = conn.execute(sa.select(climbs).where(
            climbs.c.user_id == user_id, climbs.c.discipline == discipline,
            climbs.c.status.in_(SENT_STATUSES),
        ).order_by(_grade_rank_expression(discipline).desc(), climbs.c.date.desc(), climbs.c.id.desc()).limit(1))
        found = result.mappings().first()
        return dict(found) if found else None


def _grade_rank_expression(discipline):
    ranks = {grade: rank for rank, grade in enumerate(GRADES_BY_DISCIPLINE.get(discipline, []))}
    if not ranks:
        return sa.literal(-1)
    return sa.case(ranks, value=climbs.c.grade, else_=-1)


def _best_send_rank(conn, user_id, discipline):
    """Return one scalar instead of transferring an entire private climb history."""
    result = conn.execute(sa.select(sa.func.max(_grade_rank_expression(discipline))).where(
        climbs.c.user_id == user_id, climbs.c.discipline == discipline,
        climbs.c.status.in_(SENT_STATUSES),
    )).scalar_one()
    return -1 if result is None else result


def log_climb(user_id, discipline, grade, status, climb_date, route_name="", location="",
              environment="Gym", angle="Vertical", hold_type="Mixed", notes="", state=""):
    """Appends one logged climb. Returns PR alert strings if it's a new best send."""
    with get_db() as conn:
        return _log_climb(conn, user_id, discipline, grade, status, climb_date,
                          route_name, location, environment, angle, hold_type, notes, state)


def _log_climb(conn, user_id, discipline, grade, status, climb_date, route_name="", location="",
               environment="Gym", angle="Vertical", hold_type="Mixed", notes="", state=""):
    previous_best_rank = _best_send_rank(conn, user_id, discipline) if status in SENT_STATUSES else -1
    conn.execute(climbs.insert().values(
        user_id=user_id, date=climb_date, discipline=discipline, grade=grade, status=status,
        route_name=_clean(route_name, ROUTE_MAX), location=_clean(location, LOCATION_MAX),
        environment=environment, angle=angle, hold_type=hold_type,
        notes=(notes or "").strip()[:NOTES_MAX], state=normalize_state(state),
    ))

    if status in SENT_STATUSES and grade_rank(discipline, grade) > previous_best_rank:
        return [f"🏆 New {discipline} personal best: {grade}!"]
    return []


def update_climb(user_id, climb_id, discipline, grade, status, climb_date, route_name="", location="",
                 environment="Gym", angle="Vertical", hold_type="Mixed", notes="", state=None):
    """state=None leaves the climb's state as it was."""
    values = dict(
        discipline=discipline, grade=grade, status=status, date=climb_date,
        route_name=_clean(route_name, ROUTE_MAX), location=_clean(location, LOCATION_MAX),
        environment=environment, angle=angle, hold_type=hold_type,
        notes=(notes or "").strip()[:NOTES_MAX],
    )
    if state is not None:
        values["state"] = normalize_state(state)
    with get_db() as conn:
        conn.execute(
            climbs.update()
            .where(climbs.c.id == climb_id, climbs.c.user_id == user_id)
            .values(**values)
        )


def delete_climb(user_id, climb_id):
    with get_db() as conn:
        conn.execute(climbs.delete().where(climbs.c.id == climb_id, climbs.c.user_id == user_id))


def climbed_in_state(user_id, state):
    """True once the climber has any climb or project in that state, so the
    Log screen can celebrate only the first one (the stamp)."""
    state = normalize_state(state)
    if not user_id or not state:
        return False
    with get_db() as conn:
        for table in (climbs, projects):
            if conn.execute(sa.select(table.c.id).where(
                    table.c.user_id == user_id, table.c.state == state).limit(1)).first():
                return True
    return False


def get_state_history(user_id):
    """(state, date) for each of the climber's climbs and projects with a state.
    Only the two columns the passport needs, scoped to this account."""
    if not user_id:
        return []
    with get_db() as conn:
        found = []
        for table in (climbs, projects):
            found += rows(conn.execute(
                sa.select(table.c.state, table.c.date)
                .where(table.c.user_id == user_id, table.c.state != "")))
    return found


# ----------------- PROJECTS -----------------
def log_project(user_id, discipline, grade, project_date, route_name="", location="",
                environment="Gym", angle="Vertical", hold_type="Mixed", attempts=1, notes="",
                high_point=None, state=""):
    """Adds a project. If the climber already has a project with the same
    discipline, grade and route name, adds the attempts to it instead of
    creating a duplicate. Unnamed projects match on location instead, so
    logging "V5 attempt at the gym" twice doesn't make two projects.
    Passing high_point (one of HIGH_POINTS, or "" if not noted) also saves
    this as one try, so every try and how high it got is kept.
    Returns "added" or "bumped"."""
    with get_db() as conn:
        result, project_id = _log_project_with_id(conn, user_id, discipline, grade, project_date, route_name,
                                                  location, environment, angle, hold_type, attempts, notes, state)
        if high_point is not None:
            _record_try(conn, user_id, project_id, project_date, high_point)
        return result


def _check_high_point(high_point):
    high_point = high_point or ""
    if high_point and high_point not in HIGH_POINTS:
        raise ValueError("Unknown high point.")
    return high_point


def _record_try(conn, user_id, project_id, try_date, high_point):
    conn.execute(project_tries.insert().values(
        user_id=user_id, project_id=project_id, date=try_date, high_point=_check_high_point(high_point)))


def _log_project(conn, *args, **kwargs):
    return _log_project_with_id(conn, *args, **kwargs)[0]


def _log_project_with_id(conn, user_id, discipline, grade, project_date, route_name="", location="",
                         environment="Gym", angle="Vertical", hold_type="Mixed", attempts=1, notes="", state=""):
    route_name = _clean(route_name, ROUTE_MAX)
    location = _clean(location, LOCATION_MAX)
    same_project = [
        projects.c.user_id == user_id,
        projects.c.discipline == discipline,
        projects.c.grade == grade,
        sa.func.lower(projects.c.route_name) == route_name.lower(),
    ]
    if not route_name:
        same_project.append(sa.func.lower(projects.c.location) == location.lower())
    existing = conn.execute(sa.select(projects.c.id).where(*same_project)).first()
    state = normalize_state(state)
    if existing:
        bump = {"attempts": projects.c.attempts + attempts}
        if state:
            # A project first logged without a state picks one up from a later try.
            bump["state"] = sa.case((projects.c.state == "", state), else_=projects.c.state)
        conn.execute(projects.update().where(projects.c.id == existing.id).values(**bump))
        return "bumped", existing.id
    inserted = conn.execute(projects.insert().values(
        user_id=user_id, date=project_date, discipline=discipline, grade=grade,
        route_name=route_name, location=location,
        environment=environment, angle=angle, hold_type=hold_type,
        attempts=attempts, notes=(notes or "").strip()[:NOTES_MAX], state=state,
    ))
    return "added", inserted.inserted_primary_key[0]


def get_projects(user_id):
    """A climber's active projects, newest first."""
    if not user_id:
        return []
    with get_db() as conn:
        return _projects_with_tries(conn, user_id)


def _projects_with_tries(conn, user_id):
    """get_projects inside an open transaction (the phone app's sync uses it)."""
    query = sa.select(projects).where(projects.c.user_id == user_id).order_by(projects.c.id.desc())
    found = rows(conn.execute(query))
    tries = rows(conn.execute(
        sa.select(project_tries.c.project_id, project_tries.c.high_point)
        .where(project_tries.c.user_id == user_id).order_by(project_tries.c.id)))
    by_project = {}
    for t in tries:
        by_project.setdefault(t["project_id"], []).append(t["high_point"])
    for p in found:
        points = by_project.get(p["id"], [])
        noted = [h for h in points if h in HIGH_POINTS]
        p["tries_logged"] = len(points)
        p["high_points"] = noted
        p["best_high_point"] = max(noted, key=HIGH_POINTS.index) if noted else ""
    return found


def update_project(user_id, project_id, discipline, grade, project_date, route_name="", location="",
                   environment="Gym", angle="Vertical", hold_type="Mixed", attempts=1, notes="", state=None):
    """state=None leaves the project's state as it was."""
    values = dict(
        discipline=discipline, grade=grade, date=project_date,
        route_name=_clean(route_name, ROUTE_MAX), location=_clean(location, LOCATION_MAX),
        environment=environment, angle=angle, hold_type=hold_type,
        attempts=max(1, int(attempts)), notes=(notes or "").strip()[:NOTES_MAX],
    )
    if state is not None:
        values["state"] = normalize_state(state)
    with get_db() as conn:
        conn.execute(
            projects.update()
            .where(projects.c.id == project_id, projects.c.user_id == user_id)
            .values(**values)
        )


def add_project_attempt(user_id, project_id, high_point=None, try_date=None):
    """Adds one try. With high_point (or "" if not noted) the try itself is
    saved too, dated try_date (default today, UTC)."""
    with get_db() as conn:
        updated = conn.execute(
            projects.update()
            .where(projects.c.id == project_id, projects.c.user_id == user_id)
            .values(attempts=projects.c.attempts + 1)
        )
        if updated.rowcount and high_point is not None:
            try_date = try_date or datetime.now(timezone.utc).date().isoformat()
            _record_try(conn, user_id, project_id, try_date, high_point)


def delete_project(user_id, project_id):
    with get_db() as conn:
        conn.execute(projects.delete().where(projects.c.id == project_id, projects.c.user_id == user_id))
        conn.execute(project_tries.delete().where(
            project_tries.c.project_id == project_id, project_tries.c.user_id == user_id))


def graduate_project(user_id, project_id, send_date, send_status="Redpoint"):
    """Moves a project into the climb log as a send. Returns PR alerts."""
    with get_db() as conn:
        return _graduate_project(conn, user_id, project_id, send_date, send_status) or []


def _graduate_project(conn, user_id, project_id, send_date, send_status="Redpoint"):
    """graduate_project inside an open transaction. Returns None when the
    climber has no such project (already sent, deleted, or someone else's)."""
    if send_status not in SENT_STATUSES:
        raise ValueError("Choose a completed send style.")
    found = rows(conn.execute(
        projects.delete().where(projects.c.id == project_id, projects.c.user_id == user_id)
        .returning(*projects.c)
    ))
    if not found:
        return None
    p = found[0]
    conn.execute(project_tries.delete().where(
        project_tries.c.project_id == p["id"], project_tries.c.user_id == user_id))
    previous_best_rank = _best_send_rank(conn, user_id, p["discipline"])
    # Claim and insert in one transaction: retries cannot duplicate a send,
    # and a failed insert restores the project.
    conn.execute(climbs.insert().values(**{
        key: p[key] for key in ("user_id", "discipline", "grade", "route_name",
                               "location", "environment", "angle", "hold_type", "notes", "state")
    }, date=send_date, status=send_status))
    if grade_rank(p["discipline"], p["grade"]) > previous_best_rank:
        return [f"🏆 New {p['discipline']} personal best: {p['grade']}!"]
    return []


# ----------------- SESSIONS -----------------
def log_session(user_id, started_at, ended_at):
    """Records one completed gym/crag session. Returns duration in minutes.

    A session beyond MAX_SESSION_MIN is clamped. The end time is moved with
    it rather than only the duration, so start, end and duration still agree
    with each other in the history table and the CSV export.
    """
    with get_db() as conn:
        return _log_session(conn, user_id, started_at, ended_at)


def _log_session(conn, user_id, started_at, ended_at):
    if ended_at < started_at:
        raise ValueError("A session cannot end before it starts.")
    duration_min = round((ended_at - started_at).total_seconds() / 60, 1)
    if duration_min > MAX_SESSION_MIN:
        duration_min = float(MAX_SESSION_MIN)
        ended_at = started_at + timedelta(minutes=MAX_SESSION_MIN)
    conn.execute(sessions.insert().values(
        user_id=user_id,
        date=started_at.date().isoformat(),
        started_at=started_at.isoformat(timespec="minutes"),
        ended_at=ended_at.isoformat(timespec="minutes"),
        duration_min=duration_min,
    ))
    return duration_min


def start_session_timer(user_id, started_at):
    """Saves the running timer on the profile, so a reload doesn't lose it."""
    with get_db() as conn:
        conn.execute(
            profiles.update().where(profiles.c.user_id == user_id)
            .values(active_session_started=started_at.isoformat(timespec="seconds"))
        )


def active_session_start(user_id, profile=None):
    """When the user's running session timer started, or None if it isn't running.
    Pass the already-loaded profile to skip a database round trip."""
    if profile is None:
        profile = get_profile(user_id)
    if not profile or not profile.get("active_session_started"):
        return None
    try:
        return datetime.fromisoformat(profile["active_session_started"])
    except ValueError:
        return None


def end_session_timer(user_id, ended_at):
    """Stops the running timer and logs the session. Returns its duration in
    minutes, or None if no timer was running (e.g. ended in another tab)."""
    started_at = active_session_start(user_id)
    if started_at is None:
        return None
    with get_db() as conn:
        # Only clear the exact timer we read: a double-click (or a second tab)
        # finds it already cleared and doesn't log the session twice.
        cleared = conn.execute(
            profiles.update()
            .where(profiles.c.user_id == user_id,
                   profiles.c.active_session_started == started_at.isoformat(timespec="seconds"))
            .values(active_session_started=None)
        ).rowcount
        if not cleared:
            return None
        return _log_session(conn, user_id, started_at, ended_at)


def get_sessions(user_id):
    """Logged sessions, newest first."""
    if not user_id:
        return []
    query = sa.select(sessions).where(sessions.c.user_id == user_id).order_by(sessions.c.started_at.desc())
    with get_db() as conn:
        return rows(conn.execute(query))


# ----------------- LEADERBOARD -----------------
def get_leaderboard_climbs(discipline):
    """Send counts per climber and grade in a discipline, from climbers who
    opted in to the leaderboard, tagged with their public display name (never
    their email). Counted in the database so it returns one row per grade a
    climber has sent, not one row per send."""
    # Sending the same named route again is a repeat, not new volume, so each
    # distinct name counts once - otherwise logging one route fifty times
    # reads as fifty sends, and send count is the tie-break within a grade.
    # Unnamed climbs still count per log: two "V4, no name" entries really are
    # two different gym problems, which is how most bouldering gets logged.
    route = sa.func.coalesce(climbs.c.route_name, "")
    sends = (
        sa.func.count(sa.distinct(sa.case((route != "", sa.func.lower(route)))))
        + sa.func.count(sa.case((route == "", 1)))
    ).label("sends")
    query = (
        sa.select(profiles.c.user_id, profiles.c.display_name, climbs.c.grade, sends)
        .join(profiles, profiles.c.user_id == climbs.c.user_id)
        .where(
            climbs.c.discipline == discipline,
            climbs.c.status.in_(SENT_STATUSES),
            profiles.c.show_on_leaderboard.is_(True),
        )
        .group_by(profiles.c.user_id, profiles.c.display_name, climbs.c.grade)
    )
    with get_db() as conn:
        return rows(conn.execute(query))
