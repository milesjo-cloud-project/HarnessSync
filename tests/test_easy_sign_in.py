"""Phone sign-up and sign-in with an emailed code, Google or Apple.

Fictional accounts on a temporary SQLite database. Google and Apple tokens are
signed here with a throwaway key; no network or real provider is used.
"""
import hashlib
import re
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.applications import Starlette
from starlette.testclient import TestClient

from datetime import datetime, timedelta, timezone

from harnesssync import app_api_routes, db_store as db, identity, password_auth, profile_manager as pm
from harnesssync.offline_manager import _hash
from harnesssync.app_api_routes import routes

GOOGLE_CLIENT = "fictional-client.apps.googleusercontent.com"
APPLE_APP = "com.harnesssync.app"
NONCE = "a-fictional-random-nonce-1234567890"

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def client(tmp_path, monkeypatch):
    db.configure(f"sqlite:///{tmp_path / 'easy.db'}")
    app_api_routes.sign_in_limiter.hits.clear()
    monkeypatch.setenv("HARNESSSYNC_GOOGLE_CLIENT_IDS", GOOGLE_CLIENT)
    monkeypatch.delenv("HARNESSSYNC_APPLE_AUDIENCES", raising=False)
    monkeypatch.setattr(identity, "_signing_key", lambda url, token: KEY.public_key())
    with TestClient(Starlette(routes=routes)) as test_client:
        yield test_client
    db.get_engine().dispose()


@pytest.fixture
def mailbox(monkeypatch):
    sent = []
    monkeypatch.setattr(password_auth.notifications, "is_configured", lambda: True)
    monkeypatch.setattr(password_auth.notifications, "send_email",
                        lambda subject, body, **kw: sent.append((body, kw)) or True)
    return sent


def token(issuer, audience, key=KEY, **claims):
    now = int(time.time())
    body = {"iss": issuer, "aud": audience, "sub": "fictional-subject-1", "iat": now, "exp": now + 600}
    body.update(claims)
    return jwt.encode(body, key, algorithm="RS256")


def google(**claims):
    claims.setdefault("email", "alex@example.test")
    claims.setdefault("email_verified", True)
    return token("https://accounts.google.com", GOOGLE_CLIENT, **claims)


def apple(nonce=NONCE, **claims):
    claims.setdefault("email", "alex@example.test")
    claims.setdefault("email_verified", "true")
    claims.setdefault("nonce", hashlib.sha256(nonce.encode()).hexdigest())
    return token("https://appleid.apple.com", APPLE_APP, **claims)


def bearer(value):
    return {"Authorization": f"Bearer {value}"}


# ----------------- EMAIL -----------------
def test_email_code_signs_up_a_new_climber_on_the_phone(client, mailbox):
    assert client.post("/api/v1/auth/email/start", json={"email": "New@Example.test"}).json()["sent"] is True
    code = re.search(r"code is: (\d{8})", mailbox[-1][0])[1]
    assert mailbox[-1][1] == {"recipient": "new@example.test"}
    wrong = client.post("/api/v1/auth/email/verify", json={"email": "new@example.test", "code": "00000000"
                                                            if code != "00000000" else "11111111"})
    assert wrong.status_code == 401
    body = client.post("/api/v1/auth/email/verify", json={"email": "new@example.test", "code": code}).json()
    # One step: the account is made and named, and stays off the leaderboard.
    assert body["needs_profile"] is False
    assert re.fullmatch(r"Climber \d{4}", body["account"]["display_name"])
    assert body["account"]["show_on_leaderboard"] is False
    assert client.post("/api/v1/sync", headers=bearer(body["token"]), json={"operations": []}).status_code == 200
    # The code is used up.
    assert client.post("/api/v1/auth/email/verify", json={"email": "new@example.test", "code": code}).status_code == 401


def test_email_code_for_an_existing_climber_goes_straight_in(client, mailbox):
    pm.save_profile("Alex@Example.test", "Alex")
    client.post("/api/v1/auth/email/start", json={"email": "alex@example.test"})
    code = re.search(r"code is: (\d{8})", mailbox[-1][0])[1]
    body = client.post("/api/v1/auth/email/verify", json={"email": "alex@example.test", "code": code}).json()
    assert body["needs_profile"] is False and body["account"]["display_name"] == "Alex"
    assert "Alex@Example.test" not in str(body)


def test_email_start_refuses_bad_addresses_and_fast_repeats(client, mailbox):
    assert client.post("/api/v1/auth/email/start", json={"email": "not an email"}).status_code == 400
    assert client.post("/api/v1/auth/email/start", json={"email": 5}).status_code == 400
    assert client.post("/api/v1/auth/email/start", json={"email": "a@example.test"}).status_code == 200
    assert client.post("/api/v1/auth/email/start", json={"email": "a@example.test"}).status_code == 400


# ----------------- GOOGLE -----------------
def test_google_finds_an_existing_account_by_email(client):
    pm.save_profile("Alex@Example.test", "Alex")
    pm.log_climb("Alex@Example.test", "Boulder", "V3", "Sent", "2026-01-01")
    body = client.post("/api/v1/auth/google", json={"id_token": google()}).json()
    assert body["account"]["display_name"] == "Alex"
    synced = client.post("/api/v1/sync", headers=bearer(body["token"]), json={"operations": []}).json()
    assert len(synced["snapshot"]["climbs"]) == 1


def test_google_new_climber_gets_a_suggested_name(client):
    body = client.post("/api/v1/auth/google", json={"id_token": google(given_name="Robin")}).json()
    assert body["needs_profile"] is False and body["account"]["display_name"] == "Robin"


def test_google_link_follows_the_google_account_not_a_later_email(client):
    pm.save_profile("alex@example.test", "Alex")
    client.post("/api/v1/auth/google", json={"id_token": google()})
    # Same Google account, email changed at Google: still Alex's log.
    body = client.post("/api/v1/auth/google", json={"id_token": google(email="renamed@example.test")}).json()
    assert body["account"]["display_name"] == "Alex"


@pytest.mark.parametrize("bad", [
    {"email_verified": False},
    {"email": None},
    {"aud": "someone-elses-client"},
    {"iss": "https://evil.example"},
    {"exp": int(time.time()) - 3600},
])
def test_google_refuses_tokens_that_dont_check_out(client, bad):
    claims = {k: v for k, v in bad.items() if k not in {"aud", "iss"}}
    if "aud" in bad or "iss" in bad:
        value = token(bad.get("iss", "https://accounts.google.com"), bad.get("aud", GOOGLE_CLIENT),
                      email="alex@example.test", email_verified=True)
    else:
        value = google(**claims)
    assert client.post("/api/v1/auth/google", json={"id_token": value}).status_code == 401


def test_google_refuses_a_token_signed_by_someone_else(client):
    forged = token("https://accounts.google.com", GOOGLE_CLIENT, key=OTHER_KEY, email="alex@example.test",
                   email_verified=True)
    assert client.post("/api/v1/auth/google", json={"id_token": forged}).status_code == 401


def test_google_is_off_until_a_client_id_is_set(client, monkeypatch):
    monkeypatch.delenv("HARNESSSYNC_GOOGLE_CLIENT_IDS")
    assert client.post("/api/v1/auth/google", json={"id_token": google()}).status_code == 404
    assert client.get("/api/v1").json()["sign_in"]["google"] is False


# ----------------- APPLE -----------------
def test_apple_signs_in_and_checks_the_nonce(client):
    pm.save_profile("alex@example.test", "Alex")
    ok = client.post("/api/v1/auth/apple", json={"identity_token": apple(), "nonce": NONCE})
    assert ok.status_code == 200 and ok.json()["account"]["display_name"] == "Alex"
    replay = client.post("/api/v1/auth/apple", json={"identity_token": apple(), "nonce": "another-fictional-nonce-12345"})
    assert replay.status_code == 401
    # A token carrying the nonce itself (not its hash) proves nothing: anyone holding it knows the nonce.
    unhashed = token("https://appleid.apple.com", APPLE_APP, email="alex@example.test", email_verified="true", nonce=NONCE)
    assert client.post("/api/v1/auth/apple", json={"identity_token": unhashed, "nonce": NONCE}).status_code == 401


def test_apple_without_an_email_makes_its_own_account(client):
    body = client.post("/api/v1/auth/apple", json={
        "identity_token": apple(email=None, email_verified=None, sub="fictional-apple-2"),
        "nonce": NONCE, "given_name": "Sam"}).json()
    assert body["account"]["display_name"] == "Sam"
    assert pm.get_profile("apple:fictional-apple-2")["display_name"] == "Sam"


def test_apple_token_for_another_app_is_refused(client):
    value = token("https://appleid.apple.com", "com.someone.else", email="alex@example.test", email_verified="true",
                  nonce=hashlib.sha256(NONCE.encode()).hexdigest())
    assert client.post("/api/v1/auth/apple", json={"identity_token": value, "nonce": NONCE}).status_code == 401


# ----------------- PROFILE -----------------
def token_without_profile(user_id="fictional:unnamed"):
    value = "u" * 43
    with db.get_db() as conn:
        conn.execute(db.offline_devices.insert().values(
            token_hash=_hash(value), user_id=user_id,
            expires_at=(datetime.now(timezone.utc) + timedelta(days=1)).isoformat()))
    return value


def test_profile_names_must_be_free_and_tokens_valid(client):
    pm.save_profile("fictional:taken", "Taken")
    unnamed = token_without_profile()
    assert client.post("/api/v1/sync", headers=bearer(unnamed), json={"operations": []}).status_code == 401
    taken = client.post("/api/v1/profile", headers=bearer(unnamed), json={"display_name": "taken"})
    assert taken.status_code == 400 and "taken" in taken.json()["error"]
    assert client.post("/api/v1/profile", headers=bearer(unnamed), json={"display_name": " "}).status_code == 400
    assert client.post("/api/v1/profile", headers=bearer(unnamed), json={"display_name": "x" * 31}).status_code == 400
    made = client.post("/api/v1/profile", headers=bearer(unnamed),
                       json={"display_name": "  Fictional   Newcomer ", "show_on_leaderboard": True})
    assert made.json()["account"] == {"display_name": "Fictional Newcomer", "language": "en", "show_on_leaderboard": True}
    assert client.post("/api/v1/profile", headers=bearer("not-a-real-token-at-all-123"),
                       json={"display_name": "Someone"}).status_code == 401
    assert client.post("/api/v1/profile", json={"display_name": "Someone"}).status_code == 401


def test_an_existing_profile_is_never_overwritten(client):
    pm.save_profile("alex@example.test", "Alex")
    body = client.post("/api/v1/auth/google", json={"id_token": google()}).json()
    again = client.post("/api/v1/profile", headers=bearer(body["token"]), json={"display_name": "Imposter"})
    assert again.json()["account"]["display_name"] == "Alex"


def test_deleting_an_account_removes_its_links(client):
    client.post("/api/v1/auth/google", json={"id_token": google(email="gone@example.test")})
    pm.delete_account("gone@example.test")
    with db.get_db() as conn:
        assert conn.execute(db.sign_in_identities.select()).first() is None


def test_version_lists_sign_in_methods(client, mailbox):
    assert client.get("/api/v1").json()["sign_in"] == {"email": True, "google": True, "apple": True}


# ----------------- EMAIL DELIVERY -----------------
def test_codes_go_through_brevo_when_its_key_is_set(monkeypatch):
    """Render's free plan blocks SMTP, so Brevo's HTTPS API is used when configured."""
    import json as json_module
    from harnesssync import notifications

    sent = []

    class Answer:
        status = 201
        def __enter__(self):
            return self
        def __exit__(self, *exc):
            return False

    def fake_urlopen(request, timeout):
        sent.append((request.full_url, dict(request.header_items()), json_module.loads(request.data)))
        return Answer()

    monkeypatch.setenv("HARNESSSYNC_EMAIL_ADDRESS", "sender@example.test")
    monkeypatch.setenv("HARNESSSYNC_BREVO_API_KEY", "fictional-brevo-key")
    monkeypatch.setattr(notifications.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(notifications.smtplib, "SMTP_SSL", lambda *a, **kw: pytest.fail("SMTP must not be used"))
    assert notifications.is_configured()
    assert notifications.send_email("12345678 is your HarnessSync code", "body", recipient="climber@example.test")
    url, headers, payload = sent[0]
    assert url == "https://api.brevo.com/v3/smtp/email"
    assert headers["Api-key"] == "fictional-brevo-key"
    assert payload["sender"]["email"] == "sender@example.test"
    assert payload["to"] == [{"email": "climber@example.test"}]


def test_failed_sends_are_logged_without_secrets(monkeypatch, caplog):
    from harnesssync import notifications

    def blocked(*args, **kwargs):
        raise OSError("Network is unreachable")

    monkeypatch.setenv("HARNESSSYNC_EMAIL_ADDRESS", "sender@example.test")
    monkeypatch.setenv("HARNESSSYNC_EMAIL_APP_PASSWORD", "fictional-app-password")
    monkeypatch.setattr(notifications.smtplib, "SMTP_SSL", blocked)
    with caplog.at_level("WARNING"):
        assert notifications.send_email("Code", "Your code is 12345678", recipient="climber@example.test") is False
    assert "Gmail SMTP: OSError" in caplog.text
    for private in ("fictional-app-password", "12345678", "climber@example.test"):
        assert private not in caplog.text
