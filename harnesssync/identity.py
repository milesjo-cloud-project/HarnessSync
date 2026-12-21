"""Sign-in with Google or Apple, mapped onto the same HarnessSync accounts as email.

The account key (user_id) stays what it has always been: the sign-in email.
An existing Google or password account keeps its user_id, matched by email
without regard to letter case, so nobody loses their log by switching how
they sign in. A provider's email only counts when the provider says it has
verified it; Google and Apple both do for the addresses they hand out.

Tokens are checked here, on the server: the signature against the provider's
published keys, the issuer, the audience (our own client or app IDs only),
and the expiry. Nothing the phone says about who someone is is trusted
without that.

Settings (environment variables on the server):
- HARNESSSYNC_GOOGLE_CLIENT_IDS: comma-separated Google OAuth client IDs whose
  sign-ins HarnessSync accepts. Google sign-in on the phone is off until set.
- HARNESSSYNC_APPLE_AUDIENCES: comma-separated Apple app IDs. Defaults to the
  phone app's bundle ID, com.harnesssync.app.
"""

import hashlib
import hmac
import os
from datetime import datetime, timezone

import jwt
import sqlalchemy as sa

from harnesssync.db_store import get_db, password_accounts, profiles, sign_in_identities
from harnesssync.support_store import lock_account

GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}
GOOGLE_KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs"
APPLE_ISSUER = "https://appleid.apple.com"
APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys"
DEFAULT_APPLE_AUDIENCES = "com.harnesssync.app"


class IdentityRefused(ValueError):
    """The token was invalid, expired, not for HarnessSync, or had no usable email."""


class ProviderOff(ValueError):
    """This sign-in method isn't set up on this server."""


class ProviderUnavailable(RuntimeError):
    """The provider's signing keys couldn't be fetched just now."""


def _list_env(name, default=""):
    return [value.strip() for value in os.environ.get(name, default).split(",") if value.strip()]


def google_client_ids():
    return _list_env("HARNESSSYNC_GOOGLE_CLIENT_IDS")


def apple_audiences():
    return _list_env("HARNESSSYNC_APPLE_AUDIENCES", DEFAULT_APPLE_AUDIENCES)


def email_verified(claim):
    """Providers send a JSON boolean or the string "true". Anything else is unverified."""
    if isinstance(claim, str):
        return claim.strip().lower() == "true"
    return claim is True


_key_clients = {}


def _signing_key(keys_url, token):
    """The provider's public key for this token. Keys are cached for an hour."""
    client = _key_clients.get(keys_url)
    if client is None:
        client = _key_clients[keys_url] = jwt.PyJWKClient(keys_url, cache_keys=True, lifespan=3600)
    return client.get_signing_key_from_jwt(token).key


_CONNECTION_ERROR = getattr(jwt, "PyJWKClientConnectionError", ())


def _decode(token, keys_url, audiences, issuers):
    if not isinstance(token, str) or not 20 <= len(token) <= 8192:
        raise IdentityRefused("Sign-in didn't work. Try again.")
    try:
        key = _signing_key(keys_url, token)
    except _CONNECTION_ERROR as error:
        raise ProviderUnavailable("Couldn't reach the sign-in service. Try again in a minute.") from error
    except jwt.PyJWTError as error:
        raise IdentityRefused("Sign-in didn't work. Try again.") from error
    try:
        claims = jwt.decode(
            token, key, algorithms=["RS256"], audience=audiences, leeway=60,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as error:
        raise IdentityRefused("That sign-in expired or isn't for HarnessSync. Try again.") from error
    if claims.get("iss") not in issuers or not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise IdentityRefused("That sign-in isn't for HarnessSync. Try again.")
    return claims


def verify_google(id_token):
    """A Google ID token from the phone app. Returns the verified identity."""
    audiences = google_client_ids()
    if not audiences:
        raise ProviderOff("Google sign-in isn't set up yet. Use email for now.")
    claims = _decode(id_token, GOOGLE_KEYS_URL, audiences, GOOGLE_ISSUERS)
    email = claims.get("email")
    if not isinstance(email, str) or not email or not email_verified(claims.get("email_verified")):
        raise IdentityRefused("Google hasn't verified this account's email, so it can't be used to sign in.")
    name = claims.get("given_name") or claims.get("name") or ""
    return {"provider": "google", "subject": claims["sub"], "email": email,
            "name": name if isinstance(name, str) else ""}


def verify_apple(identity_token, raw_nonce):
    """An Apple identity token from the phone app.

    The app makes a random nonce, gives Apple its SHA-256, and sends us the
    original, so a token copied from somewhere else can't be replayed here.
    Apple may leave out the email (rare); the account is then keyed to the
    Apple ID itself.
    """
    audiences = apple_audiences()
    if not audiences:
        raise ProviderOff("Sign in with Apple isn't set up yet. Use email for now.")
    if not isinstance(raw_nonce, str) or not 16 <= len(raw_nonce) <= 128:
        raise IdentityRefused("Sign-in didn't work. Try again.")
    claims = _decode(identity_token, APPLE_KEYS_URL, audiences, {APPLE_ISSUER})
    expected = hashlib.sha256(raw_nonce.encode()).hexdigest()
    if not hmac.compare_digest(str(claims.get("nonce", "")), expected):
        raise IdentityRefused("Sign-in didn't work. Try again.")
    email = claims.get("email")
    if not isinstance(email, str) or not email_verified(claims.get("email_verified")):
        email = ""
    return {"provider": "apple", "subject": claims["sub"], "email": email, "name": ""}


def user_for_email(conn, email):
    """The existing account for a verified email, or the email itself for a new one."""
    email = email.strip().casefold()
    linked = conn.execute(sa.select(password_accounts.c.user_id).where(
        password_accounts.c.email == email)).scalar()
    if linked:
        return linked
    existing = conn.execute(sa.select(profiles.c.user_id).where(
        sa.func.lower(profiles.c.user_id) == email)).scalars().all()
    if len(existing) > 1:
        raise IdentityRefused("Please contact support to connect this existing account.")
    return existing[0] if existing else email


def link(identity):
    """The user_id for a verified Google or Apple identity, linking it on first use.

    Once linked, the provider's account ID decides, even if its email later
    changes. Only the first sign-in uses the email to find an existing log.
    """
    provider, subject, email = identity["provider"], identity["subject"], identity.get("email") or ""
    if provider not in {"google", "apple"} or not subject or len(subject) > 255:
        raise IdentityRefused("Sign-in didn't work. Try again.")
    with get_db() as conn:
        lock_account(conn, f"identity:{provider}:{subject}"[:320])
        found = conn.execute(sa.select(sign_in_identities.c.user_id).where(
            sign_in_identities.c.provider == provider, sign_in_identities.c.subject == subject)).scalar()
        if found:
            return found
        user_id = user_for_email(conn, email) if email else f"{provider}:{subject}"
        conn.execute(sign_in_identities.insert().values(
            provider=provider, subject=subject, user_id=user_id, email=email.strip().casefold()[:254],
            created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        ))
        return user_id
