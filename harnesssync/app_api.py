"""The HarnessSync phone app's JSON API: sign-in, and one sync for climbs, tries and sends.

Sign-in hands the app a bearer token. It is stored like an offline device
connection (only its SHA-256 hash, in offline_devices), so "Revoke all offline
device connections" on the web signs phones out too. Two ways to get one:

- a sign-in code: a signed-in climber taps "Get a sign-in code" under
  More > Phone App and types the code into the app. Codes are single use,
  expire after 10 minutes and are stored only as a hash;
- email and password, only when the web app itself runs in password mode
  (HARNESSSYNC_AUTH_MODE=password), using the same accounts and lockouts.

Every read and write is scoped to the token's account. A record id from the
phone can never reach another climber's rows.
"""

import hashlib
import json
import os
import secrets
from datetime import date, datetime, timedelta, timezone
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from harnesssync.db_store import (
    get_db, rows, profiles, climbs, projects, offline_devices, offline_receipts, app_sign_in_codes,
)
from harnesssync.grades import HIGH_POINTS, PROJECT_STATUSES, SENT_STATUSES
from harnesssync.offline_manager import DeviceUnauthorized, _authenticate, _hash, _validate
from harnesssync.profile_manager import (
    _graduate_project, _log_climb, _log_project_with_id, _projects_with_tries, _record_try,
)

API_VERSION = 1
TOKEN_DAYS = 90
CODE_MINUTES = 10
CODE_LENGTH = 8
# No 0/O, 1/I/L or 5/S, so a code read off a screen is hard to mistype.
CODE_ALPHABET = "ABCDEFGHJKMNPQRTUVWXYZ2346789"
MAX_OPERATIONS = 100


class SignInRefused(ValueError):
    """The sign-in details were wrong, expired or already used."""


class NeedsProfile(ValueError):
    """The account exists but has never finished setup on the web."""


class PasswordSignInOff(ValueError):
    """The server isn't running in password mode."""


def _now():
    return datetime.now(timezone.utc)


def _clean_code(code):
    if not isinstance(code, str):
        return ""
    cleaned = "".join(ch for ch in code.upper() if ch not in " -")
    return cleaned if len(cleaned) == CODE_LENGTH and all(ch in CODE_ALPHABET for ch in cleaned) else ""


def format_code(code):
    return f"{code[:4]}-{code[4:]}"


def create_sign_in_code(user_id):
    """Called only from the signed-in web app. Returns the code once; only its hash is kept.
    A new code replaces any unused one for the same account."""
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    with get_db() as conn:
        if not conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == user_id)).first():
            raise SignInRefused("Sign in and create a profile first.")
        conn.execute(app_sign_in_codes.delete().where(app_sign_in_codes.c.user_id == user_id))
        conn.execute(app_sign_in_codes.insert().values(
            code_hash=_hash(code), user_id=user_id,
            expires_at=(_now() + timedelta(minutes=CODE_MINUTES)).isoformat(),
        ))
    return format_code(code)


def _issue_token(conn, user_id):
    token = secrets.token_urlsafe(32)
    expires = _now() + timedelta(days=TOKEN_DAYS)
    conn.execute(offline_devices.insert().values(
        token_hash=_hash(token), user_id=user_id, expires_at=expires.isoformat(),
    ))
    return {"token": token, "expires_at": expires.isoformat(timespec="seconds"), "account": _account(conn, user_id)}


def _account(conn, user_id):
    profile = conn.execute(sa.select(profiles).where(profiles.c.user_id == user_id)).mappings().first()
    if profile is None:
        raise DeviceUnauthorized("Sign in again.")
    return {"display_name": profile["display_name"], "language": profile["language"],
            "show_on_leaderboard": bool(profile["show_on_leaderboard"])}


def redeem_sign_in_code(code):
    """Swap a sign-in code for an app token. The code is used up either way."""
    cleaned = _clean_code(code)
    if not cleaned:
        raise SignInRefused("That code doesn't look right. Codes have 8 letters and numbers.")
    with get_db() as conn:
        found = conn.execute(app_sign_in_codes.delete().where(
            app_sign_in_codes.c.code_hash == _hash(cleaned),
        ).returning(app_sign_in_codes.c.user_id, app_sign_in_codes.c.expires_at)).first()
        if not found or found.expires_at <= _now().isoformat():
            raise SignInRefused("That code has expired or was already used. Get a new one on the web.")
        if not conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == found.user_id)).first():
            raise SignInRefused("That account no longer exists.")
        return _issue_token(conn, found.user_id)


def password_sign_in_enabled():
    return os.environ.get("HARNESSSYNC_AUTH_MODE", "").lower() == "password"


def password_sign_in(email, password):
    if not password_sign_in_enabled():
        raise PasswordSignInOff("Email and password sign-in isn't turned on. Use a sign-in code from the web.")
    if not isinstance(email, str) or not isinstance(password, str):
        raise SignInRefused("Email or password is incorrect.")
    from harnesssync import password_auth
    session = password_auth.sign_in(email, password)
    if not session or not session.get("user_id"):
        raise SignInRefused("Email or password is incorrect. After repeated attempts, wait 15 minutes.")
    with get_db() as conn:
        if not conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == session["user_id"])).first():
            raise NeedsProfile("Finish setting up your account on the HarnessSync website first.")
        return _issue_token(conn, session["user_id"])


def sign_out(token):
    """Turns off this one token. Unknown tokens are fine (already signed out)."""
    if isinstance(token, str) and 20 <= len(token) <= 100:
        with get_db() as conn:
            conn.execute(offline_devices.delete().where(offline_devices.c.token_hash == _hash(token)))


def account(token):
    with get_db() as conn:
        user_id = _authenticate(conn, token)
        return _account(conn, user_id)


# ----------------- SYNC -----------------
def _check_date(value):
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value or parsed > _now().date() + timedelta(days=1):
            raise ValueError()
    except (ValueError, TypeError):
        raise ValueError("Invalid date.") from None
    return value


def _check_project_id(value):
    if not isinstance(value, int) or isinstance(value, bool) or not 0 < value < 2**31:
        raise ValueError("Invalid project.")
    return value


def _validate_operation(operation):
    """(id, type, details, payload_hash). Climb hashes match the offline page's,
    so a queued climb is safe to retry through either endpoint."""
    if not isinstance(operation, dict) or not isinstance(operation.get("type"), str):
        raise ValueError("Invalid queued change.")
    kind = operation["type"]
    if kind == "climb":
        if set(operation) != {"id", "type", "entry"}:
            raise ValueError("Invalid queued climb.")
        operation_id, entry, payload_hash = _validate({"id": operation["id"], "entry": operation["entry"]})
        return operation_id, kind, entry, payload_hash
    try:
        operation_id = str(UUID(operation.get("id")))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("Invalid entry identifier.") from None
    if kind == "try":
        if set(operation) != {"id", "type", "project_id", "date", "high_point"}:
            raise ValueError("Invalid queued try.")
        if operation["high_point"] not in ["", *HIGH_POINTS]:
            raise ValueError("Unknown high point.")
        details = {"project_id": _check_project_id(operation["project_id"]),
                   "date": _check_date(operation["date"]), "high_point": operation["high_point"]}
    elif kind == "send":
        if set(operation) != {"id", "type", "project_id", "date", "status"}:
            raise ValueError("Invalid queued send.")
        if operation["status"] not in SENT_STATUSES:
            raise ValueError("Choose a completed send style.")
        details = {"project_id": _check_project_id(operation["project_id"]),
                   "date": _check_date(operation["date"]), "status": operation["status"]}
    else:
        raise ValueError("Unknown change type.")
    payload_hash = _hash(json.dumps({"type": kind, **details}, sort_keys=True, ensure_ascii=True))
    return operation_id, kind, details, payload_hash


def _apply(conn, user_id, kind, details):
    """Returns (alerts, skipped_reason)."""
    if kind == "climb":
        kwargs = {k: v for k, v in details.items() if k not in {"date", "status"}}
        if details["status"] in PROJECT_STATUSES:
            _, project_id = _log_project_with_id(conn, user_id, project_date=details["date"], **kwargs)
            _record_try(conn, user_id, project_id, details["date"], "")
            return [], None
        return _log_climb(conn, user_id, status=details["status"], climb_date=details["date"], **kwargs), None
    if kind == "try":
        updated = conn.execute(projects.update().where(
            projects.c.id == details["project_id"], projects.c.user_id == user_id,
        ).values(attempts=projects.c.attempts + 1))
        if not updated.rowcount:
            return [], "That project was already sent or deleted."
        _record_try(conn, user_id, details["project_id"], details["date"], details["high_point"])
        return [], None
    alerts = _graduate_project(conn, user_id, details["project_id"], details["date"], details["status"])
    if alerts is None:
        return [], "That project was already sent or deleted."
    return alerts, None


def synchronize(token, operations, language=None):
    """Apply queued climbs, tries and sends in order, then return the account's log.

    All or nothing: a refused change rolls the whole batch back. Each change id
    gets a receipt, so a retried request never doubles a climb, try or send.
    A try or send for a project that no longer exists is acknowledged and
    listed under "skipped", so the phone can drop it and say why.
    """
    if not isinstance(operations, list) or len(operations) > MAX_OPERATIONS:
        raise ValueError(f"Sync accepts at most {MAX_OPERATIONS} changes at a time.")
    from harnesssync.i18n import LANGUAGES
    if language is not None and (not isinstance(language, str) or language not in LANGUAGES):
        raise ValueError("Unsupported language.")
    validated = [_validate_operation(op) for op in operations]
    if len({v[0] for v in validated}) != len(validated):
        raise ValueError("A change identifier appears twice.")
    with get_db() as conn:
        user_id = _authenticate(conn, token)
        if conn.dialect.name == "postgresql":
            # Serialize batches for the same account, from any device.
            conn.execute(sa.select(profiles.c.user_id).where(profiles.c.user_id == user_id).with_for_update())
        if language is not None:
            conn.execute(profiles.update().where(profiles.c.user_id == user_id).values(language=language))
        insert = sqlite_insert if conn.dialect.name == "sqlite" else pg_insert
        acknowledged, skipped, alerts = [], [], []
        for operation_id, kind, details, payload_hash in validated:
            claimed = conn.execute(insert(offline_receipts).values(
                user_id=user_id, operation_id=operation_id, payload_hash=payload_hash,
            ).on_conflict_do_nothing(index_elements=["user_id", "operation_id"]))
            if claimed.rowcount:
                new_alerts, reason = _apply(conn, user_id, kind, details)
                alerts += new_alerts
                if reason:
                    skipped.append({"id": operation_id, "reason": reason})
            else:
                previous = conn.execute(sa.select(offline_receipts.c.payload_hash).where(
                    offline_receipts.c.user_id == user_id, offline_receipts.c.operation_id == operation_id,
                )).scalar_one()
                if previous != payload_hash:
                    raise ValueError("A change identifier was reused with different data.")
            acknowledged.append(operation_id)
        snapshot = {
            "account": _account(conn, user_id),
            "downloaded_at": _now().isoformat(timespec="seconds"),
            "climbs": rows(conn.execute(sa.select(climbs).where(climbs.c.user_id == user_id)
                                        .order_by(climbs.c.date.desc(), climbs.c.id.desc()))),
            "projects": _projects_with_tries(conn, user_id),
        }
        for records in (snapshot["climbs"], snapshot["projects"]):
            for record in records:
                record.pop("user_id", None)
    return {"acknowledged": acknowledged, "skipped": skipped, "alerts": alerts, "snapshot": snapshot}
