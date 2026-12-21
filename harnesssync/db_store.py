"""Database storage engine for HarnessSync.

Runs on SQLAlchemy so the same code works against:
  - a local SQLite file (default - Docker, local dev, tests), and
  - a hosted Postgres database (Neon, Supabase, ...) in production.

Streamlit Community Cloud wipes the container's disk on every reboot and
redeploy, so a deployed app must point at a hosted database. Set it in
`.streamlit/secrets.toml` (or the Cloud "Secrets" box):

    [database]
    url = "postgresql://user:password@host/dbname?sslmode=require"

or via the DATABASE_URL environment variable. If both are set, the secrets
file wins (and a warning is logged when they disagree). With neither set,
data goes to climber_profiles/harnesssync.db. Each start prints one
"HarnessSync database: ..." line saying which one is in use.
"""

import logging
import os
from contextlib import contextmanager

import sqlalchemy as sa

# Repo root (one level up from this package), where climber_profiles/ lives
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROFILES_DIR = os.path.join(BASE_DIR, "climber_profiles")
DEFAULT_SQLITE_PATH = os.path.join(PROFILES_DIR, "harnesssync.db")

metadata = sa.MetaData()

# One row per signed-in account. user_id is the login email (or "dev:<name>"
# in local dev mode); display_name is what other people see.
profiles = sa.Table(
    "profiles", metadata,
    sa.Column("user_id", sa.String(320), primary_key=True),
    sa.Column("display_name", sa.String(40), nullable=False),
    sa.Column("show_on_leaderboard", sa.Boolean, nullable=False, default=False),
    sa.Column("created_at", sa.String(32), nullable=False),
    # Start time of a running session timer, so it survives a page reload
    # (phones often reload a backgrounded tab mid-session). NULL when idle.
    sa.Column("active_session_started", sa.String(32), nullable=True),
    sa.Column("language", sa.String(10), nullable=False, server_default="en"),
)

climbs = sa.Table(
    "climbs", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("date", sa.String(10), nullable=False),
    sa.Column("discipline", sa.String(20), nullable=False),
    sa.Column("grade", sa.String(10), nullable=False),
    sa.Column("status", sa.String(20), nullable=False),
    sa.Column("route_name", sa.String(100), nullable=False, default=""),
    sa.Column("location", sa.String(100), nullable=False, default=""),
    sa.Column("environment", sa.String(20), nullable=False, default="Gym"),
    sa.Column("angle", sa.String(20), nullable=False, default="Vertical"),
    sa.Column("hold_type", sa.String(20), nullable=False, default="Mixed"),
    sa.Column("notes", sa.Text, nullable=False, default=""),
    # Two-letter US state code ("UT"), or "" when not given. Earns state stamps.
    sa.Column("state", sa.String(2), nullable=False, server_default=""),
)

projects = sa.Table(
    "projects", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("date", sa.String(10), nullable=False),
    sa.Column("discipline", sa.String(20), nullable=False),
    sa.Column("grade", sa.String(10), nullable=False),
    sa.Column("route_name", sa.String(100), nullable=False, default=""),
    sa.Column("location", sa.String(100), nullable=False, default=""),
    sa.Column("environment", sa.String(20), nullable=False, default="Gym"),
    sa.Column("angle", sa.String(20), nullable=False, default="Vertical"),
    sa.Column("hold_type", sa.String(20), nullable=False, default="Mixed"),
    sa.Column("attempts", sa.Integer, nullable=False, default=1),
    sa.Column("notes", sa.Text, nullable=False, default=""),
    sa.Column("state", sa.String(2), nullable=False, server_default=""),
)

goals = sa.Table(
    "goals", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("kind", sa.String(20), nullable=False),
    sa.Column("discipline", sa.String(20), nullable=False),
    sa.Column("target", sa.Integer, nullable=False),
    sa.Column("start_date", sa.String(10), nullable=False),
    sa.Column("end_date", sa.String(10), nullable=False),
)

sessions = sa.Table(
    "sessions", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("date", sa.String(10), nullable=False),
    sa.Column("started_at", sa.String(32), nullable=False),
    sa.Column("ended_at", sa.String(32), nullable=False),
    sa.Column("duration_min", sa.Float, nullable=False),
)

feedback = sa.Table(
    "feedback", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("display_name", sa.String(40), nullable=False),
    sa.Column("submitted_at", sa.String(32), nullable=False),  # UTC ISO timestamp
    sa.Column("category", sa.String(20), nullable=False),
    sa.Column("rating", sa.Integer, nullable=False),
    sa.Column("message", sa.Text, nullable=False),
    sa.Column("area", sa.String(40), nullable=False, server_default="General"),
    sa.Column("steps", sa.Text, nullable=False, server_default=""),
    sa.Column("expected", sa.Text, nullable=False, server_default=""),
    sa.Column("status", sa.String(30), nullable=False, server_default="Received"),
    sa.Column("owner_reply", sa.Text, nullable=False, server_default=""),
    sa.Column("updated_at", sa.String(32), nullable=False, server_default=""),
    sa.Column("incident_ref", sa.String(40), nullable=False, server_default=""),
    # Legacy AI permission retained for non-destructive database compatibility; no longer used.
    sa.Column("ai_consent", sa.Boolean, nullable=False, server_default=sa.false()),
)

support_locks = sa.Table(
    "support_locks", metadata,
    sa.Column("user_id", sa.String(320), primary_key=True),
    sa.Column("ai_day", sa.String(10), nullable=False, server_default=""),
    sa.Column("ai_count", sa.Integer, nullable=False, server_default="0"),
    sa.Column("ai_last", sa.String(32), nullable=False, server_default=""),
)

incidents = sa.Table(
    "incidents", metadata,
    sa.Column("id", sa.String(40), primary_key=True),
    sa.Column("area", sa.String(40), nullable=False),
    sa.Column("error_type", sa.String(100), nullable=False),
    sa.Column("diagnostic", sa.Text, nullable=False),
    sa.Column("first_seen", sa.String(32), nullable=False),
    sa.Column("last_seen", sa.String(32), nullable=False),
    sa.Column("occurrences", sa.Integer, nullable=False, server_default="1"),
)

notification_outbox = sa.Table(
    "notification_outbox", metadata,
    sa.Column("event_key", sa.String(100), primary_key=True),
    sa.Column("user_id", sa.String(320), nullable=False, server_default=""),
    sa.Column("subject", sa.String(200), nullable=False),
    sa.Column("body", sa.Text, nullable=False),
    sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
    sa.Column("next_attempt", sa.String(32), nullable=False),
    sa.Column("sent_at", sa.String(32), nullable=True),
    sa.Column("lease", sa.String(40), nullable=False, server_default=""),
)

# Signed-in users who want a native phone app. One row per account, so the
# count is a count of real (Google-verified) people, not form submissions.
waitlist = sa.Table(
    "waitlist", metadata,
    sa.Column("user_id", sa.String(320), primary_key=True),
    sa.Column("platform", sa.String(20), nullable=False),   # iPhone / Android / Both
    sa.Column("wants", sa.String(300), nullable=False, default=""),  # comma-separated reasons
    sa.Column("note", sa.Text, nullable=False, default=""),
    sa.Column("joined_at", sa.String(32), nullable=False),  # UTC ISO timestamp
)

offline_devices = sa.Table(
    "offline_devices", metadata,
    sa.Column("token_hash", sa.String(64), primary_key=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("expires_at", sa.String(32), nullable=False),
)

offline_receipts = sa.Table(
    "offline_receipts", metadata,
    sa.Column("user_id", sa.String(320), primary_key=True),
    sa.Column("operation_id", sa.String(36), primary_key=True),
    sa.Column("payload_hash", sa.String(64), nullable=False),
)

# Short-lived codes a signed-in climber gets on the web (More > Phone App) and
# types into the HarnessSync phone app to sign in there. Only a hash is kept,
# each code works once, and it expires after a few minutes. A new table, so
# create_all adds it on start-up without touching existing data.
app_sign_in_codes = sa.Table(
    "app_sign_in_codes", metadata,
    sa.Column("code_hash", sa.String(64), primary_key=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("expires_at", sa.String(32), nullable=False),
)

password_accounts = sa.Table(
    "password_accounts", metadata,
    sa.Column("email", sa.String(254), primary_key=True),
    sa.Column("user_id", sa.String(320), nullable=False, server_default=""),
    sa.Column("password_hash", sa.Text, nullable=False, server_default=""),
    sa.Column("revision", sa.String(64), nullable=False, server_default=""),
    sa.Column("code_hash", sa.String(64), nullable=False, server_default=""),
    sa.Column("code_expires", sa.BigInteger, nullable=False, server_default="0"),
    sa.Column("code_attempts", sa.Integer, nullable=False, server_default="0"),
    sa.Column("last_sent", sa.BigInteger, nullable=False, server_default="0"),
    sa.Column("failures", sa.Integer, nullable=False, server_default="0"),
    sa.Column("locked_until", sa.BigInteger, nullable=False, server_default="0"),
)

# One row per Google or Apple account that has signed in, pointing at the
# HarnessSync account (user_id) it belongs to. The first sign-in links it by
# its verified email, so an existing climber keeps their log. A new table, so
# create_all adds it on start-up without touching existing data.
sign_in_identities = sa.Table(
    "sign_in_identities", metadata,
    sa.Column("provider", sa.String(20), primary_key=True),
    sa.Column("subject", sa.String(255), primary_key=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("email", sa.String(254), nullable=False, server_default=""),
    sa.Column("created_at", sa.String(32), nullable=False),
)

# Gyms that run a HarnessSync pilot. Added by the owner only; climbers pick one.
gyms = sa.Table(
    "gyms", metadata,
    sa.Column("slug", sa.String(40), primary_key=True),
    sa.Column("name", sa.String(80), nullable=False),
    sa.Column("created_at", sa.String(32), nullable=False),
    # Where the gym is, so climbs logged from its flyer start in the right state.
    sa.Column("state", sa.String(2), nullable=False, server_default=""),
)

# A row here is a climber's opt-in: their gym climbs, logged on or after
# joined_on, count toward that gym's anonymous monthly wall report.
# One gym per climber. Deleting the row is how a climber opts out.
gym_members = sa.Table(
    "gym_members", metadata,
    sa.Column("user_id", sa.String(320), primary_key=True),
    sa.Column("gym_slug", sa.String(40), nullable=False, index=True),
    sa.Column("joined_on", sa.String(10), nullable=False),  # YYYY-MM-DD
)

# One row per try on a project, with how high it got. projects.attempts stays
# the total (it also counts tries typed in as a number); this keeps the detail.
project_tries = sa.Table(
    "project_tries", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("project_id", sa.Integer, nullable=False, index=True),
    sa.Column("date", sa.String(10), nullable=False),
    sa.Column("high_point", sa.String(20), nullable=False, server_default=""),
)

# Answers to the "How's HarnessSync?" survey under More: a 1-5 rating, an
# optional comment and an optional gym name. Separate from `feedback`, which
# holds private support tickets. A new table, so create_all adds it on start-up
# without touching existing data.
app_ratings = sa.Table(
    "app_ratings", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("user_id", sa.String(320), nullable=False, index=True),
    sa.Column("submitted_at", sa.String(32), nullable=False),  # UTC ISO timestamp
    sa.Column("rating", sa.Integer, nullable=False),
    sa.Column("comment", sa.Text, nullable=False, server_default=""),
    sa.Column("gym", sa.String(80), nullable=False, server_default=""),
)

_engine = None

# Set by hosts whose disk is wiped on redeploy (Render, and Streamlit Community Cloud).
HOSTED_ENV_MARKERS = ("RENDER", "STREAMLIT_SHARING_MODE")


def _secrets_database_url():
    try:
        import streamlit as st
        return st.secrets.get("database", {}).get("url")
    except Exception:
        return None


def _target(url):
    """(driver, host, port, database) of a URL, or None if it can't be parsed."""
    try:
        u = sa.engine.make_url(_normalize_url(url))
    except Exception:
        return None
    return (u.get_backend_name(), u.host, u.port, u.database)


def describe_url(url):
    """Where a database URL points, safe to log: driver, host and database name.
    Never the user name or password."""
    target = _target(url)
    if target is None:
        return "an unreadable database URL"
    backend, host, _port, database = target
    if backend == "sqlite":
        return f"a local SQLite file ({database})"
    return f"{backend} database '{database}' on {host}"


def _database_url():
    """The secrets file's [database] url wins over the DATABASE_URL environment
    variable. That order is kept so a deploy never silently switches databases,
    but a mismatch between the two is logged, since it otherwise looks like the
    app "isn't saving" to whichever one you are watching."""
    secrets_url = _secrets_database_url()
    env_url = os.environ.get("DATABASE_URL")
    if secrets_url and env_url and _target(secrets_url) != _target(env_url):
        logging.getLogger(__name__).warning(
            "The secrets file's [database] url and DATABASE_URL point at different "
            "databases. HarnessSync uses the secrets file's: %s. DATABASE_URL (%s) is "
            "ignored. Remove one of them so they can't disagree.",
            describe_url(secrets_url), describe_url(env_url),
        )
    url = secrets_url or env_url
    if url:
        return url
    if any(os.environ.get(name) for name in HOSTED_ENV_MARKERS):
        # Hosted containers lose their disk on every redeploy or restart, so
        # this fallback silently throws away every climber's log. Say so loudly.
        logging.getLogger(__name__).warning(
            "No DATABASE_URL or [database] url is set, so HarnessSync is using a local "
            "SQLite file. On a hosted service it is erased on every redeploy or restart."
        )
    os.makedirs(PROFILES_DIR, exist_ok=True)
    return f"sqlite:///{DEFAULT_SQLITE_PATH}"


def announce_database():
    """Print, at start-up, which database this process will use and where that
    setting came from, without connecting and without any credentials. Tables are
    only created on first use, so an empty database alone can't tell you whether
    the app is pointed at it."""
    try:
        if _secrets_database_url():
            source = "the secrets file's [database] url"
        elif os.environ.get("DATABASE_URL"):
            source = "DATABASE_URL"
        else:
            source = "no database setting"
        message = f"HarnessSync database: {describe_url(_database_url())} (from {source})."
    except Exception as exc:  # never let a log line stop the app starting
        message = f"HarnessSync database: couldn't read the setting ({type(exc).__name__})."
    print(message, flush=True)
    return message


def _normalize_url(url):
    """Providers hand out "postgres://" or "postgresql://". Pin the driver to
    psycopg 3 explicitly - SQLAlchemy's default Postgres driver differs
    between versions (psycopg2 in 2.0, psycopg in 2.1)."""
    url = url.strip()
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _create_engine(url):
    if url.startswith("sqlite"):
        engine = sa.create_engine(url, connect_args={"timeout": 30})

        @sa.event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):
            # WAL lets concurrent Streamlit sessions read while another writes
            dbapi_conn.execute("PRAGMA journal_mode=WAL;")
    else:
        # pre_ping: hosted Postgres (esp. Neon) drops idle connections
        engine = sa.create_engine(url, pool_pre_ping=True, pool_recycle=300)
    return engine


def configure(url=None):
    """(Re)point the app at a database and create any missing tables.
    Called lazily on first use; tests call it directly with a temp SQLite URL."""
    global _engine
    if _engine is not None:
        _engine.dispose()
    _engine = _create_engine(_normalize_url(url or _database_url()))
    _set_aside_legacy_tables(_engine)
    metadata.create_all(_engine)
    _add_missing_columns(_engine)
    return _engine


def _add_missing_columns(engine):
    """Apply small additive migrations for columns added after initial setup."""
    inspector = sa.inspect(engine)
    tables = set(inspector.get_table_names())
    additions = [
        ("climbs", "notes", "TEXT NOT NULL DEFAULT ''"),
        ("profiles", "active_session_started", "VARCHAR(32)"),
        ("profiles", "language", "VARCHAR(10) NOT NULL DEFAULT 'en'"),
        ("feedback", "area", "VARCHAR(40) NOT NULL DEFAULT 'General'"),
        ("feedback", "steps", "TEXT NOT NULL DEFAULT ''"),
        ("feedback", "expected", "TEXT NOT NULL DEFAULT ''"),
        ("feedback", "status", "VARCHAR(30) NOT NULL DEFAULT 'Received'"),
        ("feedback", "owner_reply", "TEXT NOT NULL DEFAULT ''"),
        ("feedback", "updated_at", "VARCHAR(32) NOT NULL DEFAULT ''"),
        ("feedback", "incident_ref", "VARCHAR(40) NOT NULL DEFAULT ''"),
        ("feedback", "ai_consent", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("climbs", "state", "VARCHAR(2) NOT NULL DEFAULT ''"),
        ("projects", "state", "VARCHAR(2) NOT NULL DEFAULT ''"),
        ("gyms", "state", "VARCHAR(2) NOT NULL DEFAULT ''"),
    ]
    for table, column, ddl in additions:
        if table not in tables:
            continue
        if column not in {c["name"] for c in inspector.get_columns(table)}:
            with engine.begin() as conn:
                conn.execute(sa.text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))


def _set_aside_legacy_tables(engine):
    """Pre-login databases keyed rows by a free-text climber_name. Those rows
    can't be tied to an account, so rename the old tables out of the way
    (kept, not dropped) and let create_all build the new schema."""
    inspector = sa.inspect(engine)
    existing = set(inspector.get_table_names())
    if "climbs" not in existing:
        return
    if "user_id" in {c["name"] for c in inspector.get_columns("climbs")}:
        return
    with engine.begin() as conn:
        for name in ("climbs", "projects", "sessions", "feedback"):
            if name in existing:
                conn.execute(sa.text(f'ALTER TABLE "{name}" RENAME TO "{name}_legacy"'))


def get_engine():
    if _engine is None:
        configure()
    return _engine


@contextmanager
def get_db():
    """A connection inside a transaction - commits on success, rolls back on error."""
    with get_engine().begin() as conn:
        yield conn


def rows(result):
    """Convert a SQLAlchemy result into a list of plain dicts."""
    return [dict(r._mapping) for r in result]
