"""Sign-in page in password mode: Google, an emailed code, or an email and password.

The quickest way in for a new climber is their email: we send a code, they
type it, and they're in (the account is made the first time). Google is
offered too when it's set up (see common.google_web_sign_in_configured).
Passwords still work for anyone who set one, under "Sign in with a password".
"""
import streamlit as st

from harnesssync.ui.language import tr
from harnesssync.ui.language import render_language_selector

from harnesssync import identity, password_auth
from harnesssync.support_config import HELP_URL
from harnesssync.ui.landing_redirect import send_new_visitors_to_landing
from harnesssync.ui import gym_reports
from harnesssync.ui.common import google_web_sign_in_configured, render_safely

CODE_EMAIL_KEY = "email_code_for"


def _google_user():
    """(user_id, suggested_name) for a Google sign-in on the web, or None."""
    if not google_web_sign_in_configured():
        return None
    try:
        if not st.user.is_logged_in:
            return None
        email, subject = st.user.get("email"), st.user.get("sub")
        verified = identity.email_verified(st.user.get("email_verified"))
        name = st.user.get("given_name") or st.user.get("name") or ""
    except Exception:
        return None
    if not email or not subject or not verified:
        st.error(tr("Google hasn't verified this account's email, so it can't be used to sign in. "
                    "Verify it with Google, or sign in with your email below."))
        st.button(tr("Sign out of Google"), on_click=st.logout)
        return None
    cached = st.session_state.get("google_user")
    if cached and cached[0] == subject:
        return cached[1], name
    user_id = identity.link({"provider": "google", "subject": subject, "email": email})
    st.session_state["google_user"] = (subject, user_id)
    return user_id, name


def _signed_in(session):
    st.session_state.clear()
    st.session_state["password_session"] = session
    st.rerun()


def _clear_code_email():
    st.session_state.pop(CODE_EMAIL_KEY, None)


def _render_email_code():
    pending = st.session_state.get(CODE_EMAIL_KEY)
    if not pending:
        with st.form("email_code_request"):
            email = st.text_input(tr("Your email"), max_chars=254, placeholder="you@example.com")
            if st.form_submit_button(tr("Email me a sign-in code"), type="primary", width="stretch"):
                try:
                    password_auth.request_code(email)
                    st.session_state[CODE_EMAIL_KEY] = password_auth.normalize_email(email)
                    st.rerun()
                except ValueError as error:
                    st.error(tr(str(error)))
        st.caption(tr("New to HarnessSync? This makes your account. No password needed."))
        return
    st.success(tr("We sent a code to {email}. It expires in 10 minutes. Check your spam folder if you don't see it.",
                  email=pending))
    with st.form("email_code_verify", clear_on_submit=True):
        code = st.text_input(tr("8-digit code"), max_chars=32, placeholder="1234 5678")
        if st.form_submit_button(tr("Continue"), type="primary", width="stretch"):
            try:
                _signed_in(password_auth.sign_in_with_code(pending, code))
            except ValueError as error:
                st.error(tr(str(error)))
    st.button(tr("Use a different email"), on_click=_clear_code_email)


def _render_password():
    with st.form("password_sign_in", clear_on_submit=True):
        email = st.text_input(tr("Email"), max_chars=254)
        password = st.text_input(tr("Password"), type="password", max_chars=128)
        if st.form_submit_button(tr("Sign in"), type="primary"):
            try:
                session = password_auth.sign_in(email, password)
                if session:
                    _signed_in(session)
                st.error(tr("Email or password is incorrect. After repeated attempts, wait 15 minutes."))
            except ValueError as error:
                st.error(tr(str(error)))
    st.caption(tr("Set or reset a password. First verify your email. We'll send a code that expires in 10 minutes."))
    with st.form("request_password_code"):
        setup_email = st.text_input(tr("Account email"), max_chars=254)
        if st.form_submit_button(tr("Email verification code")):
            try:
                password_auth.request_code(setup_email)
                st.success(tr("Code sent. Check your inbox and spam folder."))
            except ValueError as error:
                st.error(tr(str(error)))
    with st.form("set_password", clear_on_submit=True):
        verified_email = st.text_input(tr("Email to verify"), max_chars=254)
        code = st.text_input(tr("Verification code"), max_chars=32)
        new_password = st.text_input(tr("New password"), type="password", max_chars=128,
                                     help=tr("Use 12–128 characters."))
        confirmation = st.text_input(tr("Confirm password"), type="password", max_chars=128)
        if st.form_submit_button(tr("Set password")):
            if new_password != confirmation:
                st.error(tr("Passwords don't match."))
            else:
                try:
                    password_auth.set_password(verified_email, code, new_password)
                    st.success(tr("Password saved. Sign in above."))
                except ValueError as error:
                    st.error(tr(str(error)))


def resolve_user():
    google = _google_user()
    if google:
        return google
    session = st.session_state.get("password_session")
    user_id = password_auth.session_user(session)
    if user_id:
        return user_id, ""
    if session:
        st.session_state.clear()
    send_new_visitors_to_landing()
    render_language_selector()
    st.title("🧗 HarnessSync")
    st.subheader(tr("A simple log for every gym session"))
    render_safely("Gym", gym_reports.render_sign_in_banner)
    st.write(tr("Sign in or make a free account. Your climbing log is private to you."))
    if google_web_sign_in_configured():
        st.button(tr("Continue with Google"), on_click=st.login, args=("google",), type="primary", width="stretch")
        st.caption(tr("Or use your email"))
    _render_email_code()
    st.caption(tr("Used HarnessSync before? The same email brings back your climbs, whichever way you sign in."))
    with st.expander(tr("Sign in with a password")):
        _render_password()
    st.link_button(tr("Having trouble? Get help"), HELP_URL)
    st.stop()
