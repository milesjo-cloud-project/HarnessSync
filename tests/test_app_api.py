"""The phone app's JSON API, with fictional climbers on a temporary SQLite database."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
import sqlalchemy as sa
from starlette.applications import Starlette
from starlette.testclient import TestClient

from harnesssync import app_api, app_api_routes, db_store as db, offline_manager as offline, profile_manager as pm
from harnesssync.app_api_routes import routes


@pytest.fixture
def accounts(tmp_path):
    db.configure(f"sqlite:///{tmp_path / 'api.db'}")
    pm.save_profile("fictional:alex", "Alex")
    pm.save_profile("fictional:blair", "Blair")
    app_api_routes.sign_in_limiter.hits.clear()
    yield
    db.get_engine().dispose()


@pytest.fixture
def client(accounts):
    with TestClient(Starlette(routes=routes)) as test_client:
        yield test_client


def sign_in(client, user="fictional:alex"):
    code = app_api.create_sign_in_code(user)
    response = client.post("/api/v1/auth/code", json={"code": code})
    assert response.status_code == 200, response.text
    return response.json()["token"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def climb(status="Sent", grade="V4", **changes):
    entry = dict(discipline="Boulder", grade=grade, status=status, date="2026-01-01",
                 route_name="Fictional ridge", location="Imaginary gym", environment="Gym",
                 angle="Vertical", hold_type="Mixed", notes="")
    entry.update(changes)
    return {"id": str(uuid4()), "type": "climb", "entry": entry}


def try_op(project_id, high_point="Halfway", day="2026-01-02"):
    return {"id": str(uuid4()), "type": "try", "project_id": project_id, "date": day, "high_point": high_point}


def send_op(project_id, status="Redpoint", day="2026-01-03"):
    return {"id": str(uuid4()), "type": "send", "project_id": project_id, "date": day, "status": status}


# ----------------- SIGN-IN -----------------
def test_code_signs_in_once_and_only_as_its_owner(client):
    code = app_api.create_sign_in_code("fictional:alex")
    assert len(code) == 9 and code[4] == "-"
    response = client.post("/api/v1/auth/code", json={"code": code.lower().replace("-", " ")})
    assert response.status_code == 200
    body = response.json()
    assert body["account"]["display_name"] == "Alex"
    assert "fictional:alex" not in response.text  # the account key (an email in production) isn't sent
    assert client.get("/api/v1/me", headers=auth(body["token"])).json()["display_name"] == "Alex"
    # Used up.
    assert client.post("/api/v1/auth/code", json={"code": code}).status_code == 401


def test_new_code_replaces_old_and_expired_codes_fail(client):
    first = app_api.create_sign_in_code("fictional:alex")
    second = app_api.create_sign_in_code("fictional:alex")
    assert client.post("/api/v1/auth/code", json={"code": first}).status_code == 401
    with db.get_db() as conn:
        conn.execute(db.app_sign_in_codes.update().values(
            expires_at=(datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()))
    assert client.post("/api/v1/auth/code", json={"code": second}).status_code == 401


def test_codes_are_stored_only_as_hashes(accounts):
    code = app_api.create_sign_in_code("fictional:alex")
    with db.get_db() as conn:
        stored = conn.execute(sa.select(db.app_sign_in_codes)).mappings().all()
    assert len(stored) == 1 and code.replace("-", "") not in str(dict(stored[0]))


@pytest.mark.parametrize("body", [{}, {"code": 12345678}, {"code": "short"}, {"code": "ABCD-EFGH", "extra": 1}, []])
def test_malformed_sign_in_requests_are_refused(client, body):
    assert client.post("/api/v1/auth/code", json=body).status_code in {400, 401}


def test_sign_in_guessing_is_rate_limited(client):
    statuses = [client.post("/api/v1/auth/code", json={"code": "AAAA-AAAA"}).status_code for _ in range(12)]
    assert statuses[:10] == [401] * 10 and statuses[10:] == [429, 429]


def test_codes_need_a_profile(accounts):
    with pytest.raises(app_api.SignInRefused):
        app_api.create_sign_in_code("fictional:nobody")


def test_password_sign_in_is_off_unless_password_mode(client, monkeypatch):
    response = client.post("/api/v1/auth/password", json={"email": "alex@example.test", "password": "x" * 12})
    assert response.status_code == 404
    assert client.get("/api/v1").json()["password_sign_in"] is False

    monkeypatch.setenv("HARNESSSYNC_AUTH_MODE", "password")
    monkeypatch.setattr("harnesssync.password_auth.sign_in", lambda email, password: (
        {"user_id": "fictional:alex", "email": email} if password == "correct horse battery" else None))
    wrong = client.post("/api/v1/auth/password", json={"email": "alex@example.test", "password": "nope"})
    assert wrong.status_code == 401
    right = client.post("/api/v1/auth/password", json={"email": "alex@example.test", "password": "correct horse battery"})
    assert right.status_code == 200 and right.json()["account"]["display_name"] == "Alex"


def test_password_account_without_profile_picks_a_name_on_the_phone(client, monkeypatch):
    monkeypatch.setenv("HARNESSSYNC_AUTH_MODE", "password")
    monkeypatch.setattr("harnesssync.password_auth.sign_in", lambda email, password: {"user_id": "fictional:new"})
    response = client.post("/api/v1/auth/password", json={"email": "new@example.test", "password": "x" * 12})
    assert response.status_code == 200
    body = response.json()
    assert body["needs_profile"] is True and body["account"] is None
    # Until a name is chosen, the token can't read or sync anything.
    assert client.get("/api/v1/me", headers=auth(body["token"])).status_code == 401
    made = client.post("/api/v1/profile", headers=auth(body["token"]), json={"display_name": "Newcomer"})
    assert made.status_code == 200 and made.json()["account"]["display_name"] == "Newcomer"
    assert client.get("/api/v1/me", headers=auth(body["token"])).json()["display_name"] == "Newcomer"


def test_sign_out_and_web_revoke_turn_tokens_off(client):
    token = sign_in(client)
    other = sign_in(client)
    assert client.post("/api/v1/auth/sign-out", headers=auth(token)).status_code == 200
    assert client.get("/api/v1/me", headers=auth(token)).status_code == 401
    assert client.get("/api/v1/me", headers=auth(other)).status_code == 200
    pending = app_api.create_sign_in_code("fictional:alex")
    offline.revoke_devices("fictional:alex")
    assert client.get("/api/v1/me", headers=auth(other)).status_code == 401
    assert client.post("/api/v1/auth/code", json={"code": pending}).status_code == 401


def test_deleting_the_account_removes_codes_and_tokens(client):
    token = sign_in(client)
    app_api.create_sign_in_code("fictional:alex")
    pm.delete_account("fictional:alex")
    assert client.get("/api/v1/me", headers=auth(token)).status_code == 401
    with db.get_db() as conn:
        assert conn.execute(sa.select(db.app_sign_in_codes)).first() is None


def test_requests_without_a_token_are_refused(client):
    assert client.get("/api/v1/me").status_code == 401
    assert client.post("/api/v1/sync", json={"operations": []}).status_code == 401
    assert client.post("/api/v1/sync", json={"operations": []}, headers=auth("x" * 40)).status_code == 401


# ----------------- SYNC -----------------
def test_climbs_tries_and_sends_sync_in_order(client):
    token = sign_in(client)
    project = climb("Project", grade="V6", route_name="Fictional arete")
    first = client.post("/api/v1/sync", headers=auth(token), json={"operations": [climb(), project]}).json()
    assert len(first["acknowledged"]) == 2 and first["skipped"] == []
    assert first["alerts"] == ["🏆 New Boulder personal best: V4!"]
    [saved] = first["snapshot"]["projects"]
    assert saved["attempts"] == 1 and "user_id" not in saved

    tries = [try_op(saved["id"], "Halfway"), try_op(saved["id"], "Past the crux")]
    second = client.post("/api/v1/sync", headers=auth(token), json={"operations": tries}).json()
    [saved] = second["snapshot"]["projects"]
    assert saved["attempts"] == 3 and saved["best_high_point"] == "Past the crux" and saved["tries_logged"] == 3

    third = client.post("/api/v1/sync", headers=auth(token), json={"operations": [send_op(saved["id"])]}).json()
    assert third["snapshot"]["projects"] == []
    assert third["alerts"] == ["🏆 New Boulder personal best: V6!"]
    sent = [c for c in third["snapshot"]["climbs"] if c["route_name"] == "Fictional arete"]
    assert sent[0]["status"] == "Redpoint" and sent[0]["date"] == "2026-01-03"


def test_retries_never_double_a_try_or_send(client):
    token = sign_in(client)
    client.post("/api/v1/sync", headers=auth(token), json={"operations": [climb("Attempt")]})
    project_id = pm.get_projects("fictional:alex")[0]["id"]
    batch = [try_op(project_id), send_op(project_id)]
    for _ in range(3):
        result = client.post("/api/v1/sync", headers=auth(token), json={"operations": batch}).json()
        assert result["acknowledged"] == [op["id"] for op in batch]
    assert pm.get_projects("fictional:alex") == []
    assert len(pm.get_climbs("fictional:alex")) == 1


def test_try_or_send_on_a_gone_project_is_skipped_not_failed(client):
    token = sign_in(client)
    client.post("/api/v1/sync", headers=auth(token), json={"operations": [climb("Project")]})
    project_id = pm.get_projects("fictional:alex")[0]["id"]
    pm.graduate_project("fictional:alex", project_id, "2026-01-02")  # sent on the web meanwhile
    ops = [try_op(project_id), send_op(project_id)]
    result = client.post("/api/v1/sync", headers=auth(token), json={"operations": ops}).json()
    assert result["acknowledged"] == [op["id"] for op in ops]
    assert [s["id"] for s in result["skipped"]] == [op["id"] for op in ops]
    assert len(pm.get_climbs("fictional:alex")) == 1


def test_one_climber_cannot_touch_anothers_project(client):
    blair = sign_in(client, "fictional:blair")
    pm.log_project("fictional:alex", "Boulder", "V5", "2026-01-01", route_name="Alex's secret")
    project_id = pm.get_projects("fictional:alex")[0]["id"]
    result = client.post("/api/v1/sync", headers=auth(blair),
                         json={"operations": [try_op(project_id), send_op(project_id)]}).json()
    assert len(result["skipped"]) == 2
    assert result["snapshot"]["projects"] == [] and result["snapshot"]["climbs"] == []
    assert pm.get_projects("fictional:alex")[0]["attempts"] == 1


@pytest.mark.parametrize("bad", [
    {"type": "dance"},
    {"type": "try", "project_id": "1", "date": "2026-01-01", "high_point": ""},
    {"type": "try", "project_id": True, "date": "2026-01-01", "high_point": ""},
    {"type": "try", "project_id": 1, "date": "2026-01-01", "high_point": "Summit"},
    {"type": "send", "project_id": 1, "date": "2026-01-01", "status": "Attempt"},
    {"type": "send", "project_id": 1, "date": "2999-01-01", "status": "Redpoint"},
    {"type": "send", "project_id": 1, "date": "2026-1-1", "status": "Redpoint"},
    {"type": "send", "project_id": 1, "date": "2026-01-01", "status": "Redpoint", "extra": 1},
])
def test_invalid_changes_roll_back_the_whole_batch(client, bad):
    token = sign_in(client)
    response = client.post("/api/v1/sync", headers=auth(token),
                           json={"operations": [climb(), {"id": str(uuid4()), **bad}]})
    assert response.status_code == 400
    assert pm.get_climbs("fictional:alex") == []


def test_reused_id_with_other_data_and_duplicate_ids_are_refused(client):
    token = sign_in(client)
    op = climb()
    client.post("/api/v1/sync", headers=auth(token), json={"operations": [op]})
    changed = {**op, "entry": {**op["entry"], "grade": "V9"}}
    assert client.post("/api/v1/sync", headers=auth(token), json={"operations": [changed]}).status_code == 400
    assert client.post("/api/v1/sync", headers=auth(token), json={"operations": [climb()] * 2}).status_code == 400
    assert len(pm.get_climbs("fictional:alex")) == 1


def test_climbs_queued_for_the_offline_page_are_safe_to_retry_here(accounts):
    token = offline.create_device("fictional:alex")
    op = climb()
    offline.synchronize(token, [{"id": op["id"], "entry": op["entry"]}])
    result = app_api.synchronize(token, [op])
    assert result["acknowledged"] == [op["id"]]
    assert len(pm.get_climbs("fictional:alex")) == 1


def test_sync_limits_and_language(client):
    token = sign_in(client)
    too_many = [climb() for _ in range(101)]
    assert client.post("/api/v1/sync", headers=auth(token), json={"operations": too_many}).status_code == 400
    assert client.post("/api/v1/sync", headers=auth(token), content=b"{" + b" " * 300_000).status_code == 413
    result = client.post("/api/v1/sync", headers=auth(token), json={"operations": [], "language": "fr"}).json()
    assert result["snapshot"]["account"]["language"] == "fr"
    assert client.post("/api/v1/sync", headers=auth(token), json={"operations": [], "language": "xx"}).status_code == 400


def test_responses_are_never_cached(client):
    token = sign_in(client)
    response = client.get("/api/v1/me", headers=auth(token))
    assert response.headers["cache-control"] == "no-store"
