"""Email delivery: sign-in codes, feedback submissions and session-time reports.

Two ways to send, configured in `.streamlit/secrets.toml` (or the environment):

    [email]
    address = "you@gmail.com"            # the From address
    app_password = "xxxx xxxx xxxx xxxx" # Gmail SMTP with an app password
    brevo_api_key = "xkeysib-..."        # or: Brevo's HTTPS API (preferred when set)
    to_address = "you@gmail.com"         # optional, defaults to `address`

Render's free web services block outbound SMTP (ports 25, 465 and 587), so
Gmail SMTP only works there on a paid instance. Brevo's API goes over HTTPS
(port 443) and works on any plan; its `address` must be a sender verified in
Brevo. HARNESSSYNC_BREVO_API_KEY in the environment also works.

Never raises - a missing/broken email config should never lose a feedback
submission or block the app. Data is always saved to disk first; email is a
best-effort notification on top of that, not the source of truth.
"""

import json
import logging
import os
import smtplib
import urllib.request
from email.mime.text import MIMEText

import streamlit as st

SMTP_HOST = "smtp.gmail.com"
SMTP_PORT = 465
BREVO_URL = "https://api.brevo.com/v3/smtp/email"

log = logging.getLogger(__name__)


def _get_email_secrets():
    # A scheduled worker has no Streamlit secrets file. Keep this configuration
    # self-contained so a partial environment never mixes two SMTP accounts.
    environment = {
        "address": os.environ.get("HARNESSSYNC_EMAIL_ADDRESS", ""),
        "app_password": os.environ.get("HARNESSSYNC_EMAIL_APP_PASSWORD", ""),
        "to_address": os.environ.get("HARNESSSYNC_EMAIL_TO_ADDRESS", ""),
    }
    if any(environment.values()):
        environment["to_address"] = environment["to_address"] or environment["address"]
        return environment
    try:
        return st.secrets.get("email", {})
    except Exception:
        return {}


def _brevo_key(secrets):
    return os.environ.get("HARNESSSYNC_BREVO_API_KEY", "") or secrets.get("brevo_api_key", "")


def is_configured() -> bool:
    secrets = _get_email_secrets()
    return bool(secrets.get("address") and (secrets.get("app_password") or _brevo_key(secrets)))


def _send_with_brevo(api_key, sender, to_address, subject, body):
    payload = {
        "sender": {"name": "HarnessSync", "email": sender},
        "to": [{"email": to_address}],
        "subject": subject,
        "textContent": body,
    }
    request = urllib.request.Request(
        BREVO_URL, data=json.dumps(payload).encode(), method="POST",
        headers={"api-key": api_key, "accept": "application/json", "content-type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        if not 200 <= response.status < 300:
            raise RuntimeError(f"Brevo answered {response.status}")


def send_email(subject, body, *, recipient=None) -> bool:
    """Best-effort send. Returns True on success, False otherwise (including
    when email isn't configured at all - that's a no-op, not an error)."""
    secrets = _get_email_secrets()
    address = secrets.get("address")
    app_password = secrets.get("app_password")
    brevo_key = _brevo_key(secrets)
    if not address or not (app_password or brevo_key):
        return False

    to_address = recipient or secrets.get("to_address", address)

    if brevo_key:
        try:
            _send_with_brevo(brevo_key, address, to_address, subject, body)
            return True
        except Exception as error:
            # Never log the key, the recipient or the body (it can hold a sign-in code).
            detail = f" (HTTP {error.code})" if hasattr(error, "code") else ""
            log.warning("Email not sent through Brevo: %s%s", type(error).__name__, detail)
            return False

    msg = MIMEText(body)
    msg["Subject"] = subject
    msg["From"] = address
    msg["To"] = to_address

    try:
        with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.login(address, app_password)
            server.sendmail(address, [to_address], msg.as_string())
        return True
    except Exception as error:
        # On Render's free plan this is usually OSError: SMTP ports are blocked there.
        log.warning("Email not sent through Gmail SMTP: %s", type(error).__name__)
        return False
