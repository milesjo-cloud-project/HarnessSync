"""HTTP routes for the phone app's JSON API, under /api/v1. Bearer tokens only, no cookies.

GET  /api/v1                                                   -> API version and which sign-ins are on
POST /api/v1/auth/email/start  {"email": ...}                   -> emails an 8-digit code (also signs up)
POST /api/v1/auth/email/verify {"email": ..., "code": ...}      -> token
POST /api/v1/auth/google       {"id_token": ...}                -> token
POST /api/v1/auth/apple        {"identity_token": ..., "nonce": ..., "given_name"?} -> token
POST /api/v1/auth/code       {"code": "ABCD-2345"}            -> token
POST /api/v1/auth/password   {"email": ..., "password": ...}  -> token (password mode only)
POST /api/v1/profile         {"display_name": ..., "show_on_leaderboard"?, "language"?} -> account (new accounts)
POST /api/v1/auth/sign-out                                     -> turns this token off
GET  /api/v1/me                                                -> display name and language
POST /api/v1/sync            {"operations": [...], "language"?} -> receipts and the climber's log

Every sign-in answers {token, expires_at, account, needs_profile, suggested_name}.
"""

import json
import threading
import time

import anyio
from starlette.responses import JSONResponse
from starlette.routing import Route

from harnesssync import app_api, identity
from harnesssync.offline_manager import DeviceUnauthorized

HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}
MAX_BODY = 250_000
UNAVAILABLE = "HarnessSync is unavailable right now. Your changes are still saved on this phone."


class _Limiter:
    """Small in-memory brake on sign-in guessing: a few tries per address per window.
    Codes are single use and short lived, so this only has to slow scripts down."""

    def __init__(self, limit, window_seconds):
        self.limit, self.window = limit, window_seconds
        self.hits = {}
        self.lock = threading.Lock()

    def allow(self, key, now=None):
        now = time.monotonic() if now is None else now
        with self.lock:
            recent = [t for t in self.hits.get(key, []) if now - t < self.window]
            if len(self.hits) > 10_000:
                self.hits.clear()
            if len(recent) >= self.limit:
                self.hits[key] = recent
                return False
            self.hits[key] = recent + [now]
            return True


sign_in_limiter = _Limiter(limit=10, window_seconds=300)


def _error(message, status):
    return JSONResponse({"error": message}, status_code=status, headers=HEADERS)


def _client(request):
    # The last X-Forwarded-For entry is the one Render's proxy added; earlier
    # entries come from the caller and could be made up to dodge the limit.
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[-1].strip() or (request.client.host if request.client else "unknown")


async def _json(request, keys):
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > MAX_BODY:
            raise OverflowError()
    payload = json.loads(body or b"null")
    if not isinstance(payload, dict) or not set(payload) <= keys:
        raise ValueError("Invalid request.")
    return payload


def _token(request):
    authorization = request.headers.get("authorization", "")
    return authorization[7:] if authorization.startswith("Bearer ") else None


async def _run(call, *args):
    """Run blocking database work off the event loop and map errors to statuses."""
    try:
        return JSONResponse(await anyio.to_thread.run_sync(call, *args), headers=HEADERS)
    except DeviceUnauthorized:
        return _error("Your sign-in has expired or was turned off. Sign in again.", 401)
    except identity.ProviderOff as error:
        return _error(str(error), 404)
    except identity.IdentityRefused as error:
        return _error(str(error), 401)
    except identity.ProviderUnavailable as error:
        return _error(str(error), 503)
    except app_api.PasswordSignInOff as error:
        return _error(str(error), 404)
    except app_api.NeedsProfile as error:
        return _error(str(error), 409)
    except app_api.SignInRefused as error:
        return _error(str(error), 401)
    except (ValueError, TypeError) as error:
        return _error(str(error), 400)
    except Exception:
        return _error(UNAVAILABLE, 503)


async def sign_in_with_code(request):
    if not sign_in_limiter.allow(_client(request)):
        return _error("Too many tries. Wait a few minutes and try again.", 429)
    try:
        payload = await _json(request, {"code"})
    except OverflowError:
        return _error("Request too large.", 413)
    except ValueError:
        return _error("Invalid request.", 400)
    return await _run(app_api.redeem_sign_in_code, payload.get("code"))


async def sign_in_with_password(request):
    if not sign_in_limiter.allow(_client(request)):
        return _error("Too many tries. Wait a few minutes and try again.", 429)
    try:
        payload = await _json(request, {"email", "password"})
    except OverflowError:
        return _error("Request too large.", 413)
    except ValueError:
        return _error("Invalid request.", 400)
    return await _run(app_api.password_sign_in, payload.get("email"), payload.get("password"))


async def _sign_in(request, keys, call, *names):
    """Shared by every sign-in route: rate limit, read the body, run the call."""
    if not sign_in_limiter.allow(_client(request)):
        return _error("Too many tries. Wait a few minutes and try again.", 429)
    try:
        payload = await _json(request, keys)
    except OverflowError:
        return _error("Request too large.", 413)
    except ValueError:
        return _error("Invalid request.", 400)
    return await _run(call, *(payload.get(name) for name in names))


async def start_email_sign_in(request):
    return await _sign_in(request, {"email"}, app_api.start_email_sign_in, "email")


async def email_sign_in(request):
    return await _sign_in(request, {"email", "code"}, app_api.email_sign_in, "email", "code")


async def google_sign_in(request):
    return await _sign_in(request, {"id_token"}, app_api.google_sign_in, "id_token")


async def apple_sign_in(request):
    return await _sign_in(request, {"identity_token", "nonce", "given_name"}, app_api.apple_sign_in,
                          "identity_token", "nonce", "given_name")


async def create_profile(request):
    token = _token(request)
    if not token:
        return _error("Sign in to HarnessSync.", 401)
    try:
        payload = await _json(request, {"display_name", "show_on_leaderboard", "language"})
    except OverflowError:
        return _error("Request too large.", 413)
    except ValueError:
        return _error("Invalid request.", 400)
    return await _run(app_api.create_profile, token, payload.get("display_name"),
                      payload.get("show_on_leaderboard", False), payload.get("language"))


async def sign_out(request):
    token = _token(request)
    if token:
        try:
            await anyio.to_thread.run_sync(app_api.sign_out, token)
        except Exception:
            return _error(UNAVAILABLE, 503)
    return JSONResponse({"signed_out": True}, headers=HEADERS)


async def me(request):
    token = _token(request)
    if not token:
        return _error("Sign in to HarnessSync.", 401)
    return await _run(app_api.account, token)


async def sync(request):
    token = _token(request)
    if not token:
        return _error("Sign in to HarnessSync.", 401)
    try:
        payload = await _json(request, {"operations", "language"})
        if "operations" not in payload:
            raise ValueError("Invalid request.")
    except OverflowError:
        return _error("Sync request too large.", 413)
    except ValueError:
        return _error("Invalid sync request.", 400)
    return await _run(app_api.synchronize, token, payload["operations"], payload.get("language"))


def _email_codes_on():
    try:
        from harnesssync import notifications
        return notifications.is_configured()
    except Exception:
        return False


async def version(request):
    """Which sign-in buttons the phone should show. Client IDs aren't secret,
    but none are sent: the app is built with its own."""
    return JSONResponse({
        "api": app_api.API_VERSION,
        "password_sign_in": app_api.password_sign_in_enabled(),
        "sign_in": {
            "email": _email_codes_on(),
            "google": bool(identity.google_client_ids()),
            "apple": bool(identity.apple_audiences()),
        },
    }, headers=HEADERS)


routes = [
    Route("/api/v1", version, methods=["GET"]),
    Route("/api/v1/auth/email/start", start_email_sign_in, methods=["POST"]),
    Route("/api/v1/auth/email/verify", email_sign_in, methods=["POST"]),
    Route("/api/v1/auth/google", google_sign_in, methods=["POST"]),
    Route("/api/v1/auth/apple", apple_sign_in, methods=["POST"]),
    Route("/api/v1/auth/code", sign_in_with_code, methods=["POST"]),
    Route("/api/v1/auth/password", sign_in_with_password, methods=["POST"]),
    Route("/api/v1/auth/sign-out", sign_out, methods=["POST"]),
    Route("/api/v1/profile", create_profile, methods=["POST"]),
    Route("/api/v1/me", me, methods=["GET"]),
    Route("/api/v1/sync", sync, methods=["POST"]),
]
