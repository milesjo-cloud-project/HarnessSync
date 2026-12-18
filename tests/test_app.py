"""Runs the Streamlit UI script itself, so a crash anywhere in the page fails CI.

The Docker smoke test only proves the server starts: Streamlit's health check
answers before the UI script has run once.
"""

import os
import shutil
import tempfile
import unittest
from unittest import mock

from streamlit.testing.v1 import AppTest

from harnesssync import db_store, profile_manager
from harnesssync.grades import SENT_STATUSES

APP_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "streamlit_app.py")
USER = "dev:guest"  # dev mode's default "Guest" climber


class TestApp(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp()
        db_store.configure(f"sqlite:///{os.path.join(self.test_dir, 'app.db')}")
        self._old_dev_mode = os.environ.get("HARNESSSYNC_DEV_MODE")
        os.environ["HARNESSSYNC_DEV_MODE"] = "1"

    def tearDown(self):
        if self._old_dev_mode is None:
            os.environ.pop("HARNESSSYNC_DEV_MODE", None)
        else:
            os.environ["HARNESSSYNC_DEV_MODE"] = self._old_dev_mode
        db_store.get_engine().dispose()
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def _run(self, at=None, allow_error=False):
        if at is None:
            at = AppTest.from_file(APP_PATH, default_timeout=30)
            # Blank out a local .streamlit/secrets.toml so the run is the same
            # on a dev machine as in CI: dev mode, no Google sign-in, no email.
            at.secrets["auth"] = {}
            at.secrets["email"] = {}
            at.secrets["support"] = {}
        # AppTest does not yet serialize tracked tabs as widgets. Re-apply the
        # selected label to emulate the browser sending it with each rerun.
        if "main_tabs" in at.session_state:
            at.session_state["main_tabs"] = at.session_state["main_tabs"]
        at.run()
        self.assertEqual([e.value for e in at.exception], [])
        if not allow_error:
            self.assertEqual([e.value for e in at.error], [])
        return at

    def _button(self, at, label):
        return next(b for b in at.button if b.label == label)

    MORE = ["🏆 Leaderboard", "📱 Phone App", "💬 Help & report a problem", "📖 Guide & Reference"]

    def _tab(self, at, label, allow_error=False):
        """Opens a main tab, or a section under More, by its label in any language."""
        from harnesssync.i18n import LANGUAGES, translate
        for section in self.MORE:
            for code in LANGUAGES:
                if label == translate(section, code):
                    at.session_state["main_tabs"] = translate("☰ More", code)
                    at.session_state["more_section"] = section
                    return self._run(at, allow_error=allow_error)
        at.session_state["main_tabs"] = label
        return self._run(at, allow_error=allow_error)

    def test_page_renders(self):
        at = self._run()
        self.assertEqual(
            [t.label for t in at.tabs][:4],
            ["🧗 Log a climb", "🎯 Projects", "📊 Progress", "☰ More"],
        )
        at = self._tab(at, "💬 Help & report a problem")
        self.assertNotIn("Ask the support assistant", [e.label for e in at.expander])
        self.assertFalse(any("OpenAI" in w.label or "Ollama" in w.label for w in at.checkbox))

    def test_log_climb_from_main_flow(self):
        at = self._run()
        self._button(at, "Save climb").click()
        at = self._run(at)
        self.assertEqual(len(profile_manager.get_climbs(USER)), 1)
        at = self._tab(at, "📊 Progress")
        total = next(m for m in at.metric if m.label == "Total Climbs Logged")
        self.assertEqual(total.value, "1")

    def test_offline_device_connection_and_revocation(self):
        from harnesssync.offline_manager import synchronize, DeviceUnauthorized
        with mock.patch.dict(os.environ, {"HARNESSSYNC_OFFLINE_ENABLED": "1"}):
            at = self._tab(self._run(), "📱 Phone App")
            self._button(at, "Connect this device for offline use").click()
            at = self._run(at)
            account, link = at.session_state["offline_connection"]
            self.assertEqual(account, USER)
            self.assertIn("/offline/?lang=en#device=", link)
            token = link.split("#device=", 1)[1]
            self.assertEqual(synchronize(token, [])["snapshot"]["account"], USER)
            self._button(at, "Revoke all offline device connections").click()
            self._run(at)
            with self.assertRaises(DeviceUnauthorized):
                synchronize(token, [])

    def test_phone_app_sign_in_code_signs_in_this_account(self):
        from harnesssync import app_api
        with mock.patch.dict(os.environ, {"HARNESSSYNC_OFFLINE_ENABLED": "1"}):
            at = self._tab(self._run(), "📱 Phone App")
            self._button(at, "Get a sign-in code").click()
            at = self._run(at)
            account, code = at.session_state["app_sign_in_code"]
            self.assertEqual(account, USER)
            self.assertTrue(any(c.value == code for c in at.code))
            token = app_api.redeem_sign_in_code(code)["token"]
            self.assertEqual(app_api.synchronize(token, [])["snapshot"]["account"]["display_name"],
                             profile_manager.get_profile(USER)["display_name"])

    def test_achievements_are_private_and_refresh_after_deletion(self):
        at = self._tab(self._run(), "📊 Progress")
        at.segmented_control(key="progress_view").set_value("Achievements")
        at = self._run(at)
        self.assertTrue(any("unlock an achievement" in e.value for e in at.info))
        profile_manager.log_climb("other@example.com", "Boulder", "V9", "Flash", "2026-01-01")
        profile_manager.log_climb(USER, "Boulder", "V2", "Sent", "2026-01-01")
        at = self._run(at)
        selector = at.selectbox(key="achievement_card")
        self.assertTrue(any("First V2 send" in option for option in selector.options))
        self.assertFalse(any("V9" in option for option in selector.options))
        self.assertTrue(any(b.label == "Download achievement card" for b in at.get("download_button")))
        # Keep a selected award while its supporting record disappears.
        selector.set_value("grade-boulder-V2")
        at = self._run(at)
        profile_manager.delete_climb(USER, profile_manager.get_climbs(USER)[0]["id"])
        at = self._run(at)
        self.assertTrue(any("unlock an achievement" in e.value for e in at.info))
        profile_manager.log_climb(USER, "Rope", "5.8", "Flash", "2026-01-02")
        at = self._run(at)
        self.assertTrue(any("First 5.8 send" in option for option in at.selectbox(key="achievement_card").options))

    def test_deselecting_discipline_does_not_crash(self):
        at = self._run()
        at.segmented_control(key="quick_log_discipline").set_value(None)
        at = self._run(at)
        self.assertTrue(any("Choose Boulder or Rope" in e.value for e in at.info))
        self.assertEqual(profile_manager.get_climbs(USER), [])

    def test_session_timer(self):
        at = self._run()
        self._button(at, "▶️ Start Session").click()
        at = self._run(at)
        self.assertIsNotNone(profile_manager.active_session_start(USER))
        self._button(at, "⏹ End Session").click()
        self._run(at)
        self.assertIsNone(profile_manager.active_session_start(USER))
        self.assertEqual(len(profile_manager.get_sessions(USER)), 1)

    def test_language_selection_saves_and_translates_climbing_flows(self):
        from harnesssync.i18n import LANGUAGES, translate
        at = self._run()
        for code in LANGUAGES:
            at.selectbox(key="ui_language").set_value(code)
            at = self._run(at)
            self.assertEqual(profile_manager.get_profile(USER)["language"], code)
            self.assertIn(translate("Save climb", code), [b.label for b in at.button])
            self.assertIn(translate("🧗 Log a climb", code), [tab.label for tab in at.tabs])
        self._button(at, translate("Save climb", "zh")).click()
        at = self._run(at)
        saved = profile_manager.get_climbs(USER)[0]
        self.assertEqual(saved["discipline"], "Boulder")
        self.assertEqual(saved["status"], "Sent")
        self.assertEqual(saved["environment"], "Gym")
        at = self._tab(at, translate("📊 Progress", "zh"))
        at.segmented_control(key="progress_view").set_value("Achievements")
        at = self._run(at)
        self.assertIn(translate("Achievements", "zh"), [e.value for e in at.subheader])
        at.selectbox(key="ui_language").set_value("fr")
        at = self._run(at)
        self.assertEqual(at.session_state["main_tabs"], translate("📊 Progress", "fr"))
        self.assertIn(translate("Achievements", "fr"), [e.value for e in at.subheader])
        fresh = self._run()
        self.assertEqual(fresh.selectbox(key="ui_language").value, "fr")

    def test_progress_goal_and_recap_flow(self):
        from harnesssync.progress_manager import get_goals
        at = self._tab(self._run(), "📊 Progress")
        at.segmented_control(key="progress_view").set_value("Personal goals")
        at = self._run(at)
        self._button(at, "Save goal").click()
        at = self._run(at)
        self.assertEqual(len(get_goals(USER)), 1)
        self.assertTrue(any("0 / 10" in e.proto.text for e in at.get("progress")))
        self._button(at, "Remove goal").click()
        at = self._run(at)
        self.assertEqual(get_goals(USER), [])
        at.segmented_control(key="progress_view").set_value("Session recaps")
        at = self._run(at)
        self.assertTrue(any("finish a timed session" in e.value for e in at.info))
        profile_manager.log_climb(USER, "Boulder", "V3", "Sent", "2026-01-01")
        at = self._run(at)
        self.assertEqual(at.selectbox(key="recap_date").value, "2026-01-01")
        self.assertEqual(next(m.value for m in at.metric if m.label == "Sends"), "1")

    def test_quick_log_reuses_grade_and_location_without_reusing_route(self):
        at = self._run()
        at.pills(key="quick_grade_Boulder").set_value("V4")
        next(w for w in at.text_input if w.label == "Gym or crag (optional)").set_value("Imaginary gym")
        next(w for w in at.text_input if w.label == "Route or problem name (optional)").set_value("One route")
        self._button(at, "Save climb").click()
        at = self._run(at)
        self.assertEqual(at.pills(key="quick_grade_Boulder").value, "V4")
        self.assertEqual(next(w.value for w in at.text_input if w.label == "Gym or crag (optional)"), "Imaginary gym")
        self.assertEqual(next(w.value for w in at.text_input if w.label == "Route or problem name (optional)"), "")
        self._button(at, "Save climb").click()
        self._run(at)
        records = profile_manager.get_climbs(USER)
        self.assertEqual([c["grade"] for c in records], ["V4", "V4"])
        self.assertEqual([c["route_name"] for c in records], ["", "One route"])
        next(w for w in at.text_input if w.label == "Climber Name").set_value("Other")
        at = self._run(at)
        self.assertEqual(at.pills(key="quick_grade_Boulder").value, "VB")
        self.assertEqual(next(w.value for w in at.text_input if w.label == "Gym or crag (optional)"), "")


    def test_language_change_from_phone_refreshes_main_app_and_marks_english_help(self):
        from harnesssync.i18n import translate
        at = self._run()
        profile_manager.set_language(USER, "ja")
        at = self._run(at)
        self.assertEqual(at.selectbox(key="ui_language").value, "ja")
        at = self._tab(at, translate("📖 Guide & Reference", "ja"))
        self.assertTrue(any("English" in e.value or "英語" in e.value for e in at.info))

    def test_progress_views_render_in_every_supported_language(self):
        from harnesssync.i18n import LANGUAGES, translate
        at = self._run()
        profile_manager.log_climb(USER, "Boulder", "V2", "Sent", "2026-01-01")
        for language in LANGUAGES:
            at.selectbox(key="ui_language").set_value(language)
            at = self._run(at)
            at = self._tab(at, translate("📊 Progress", language))
            for view in ("Personal goals", "Session recaps", "Achievements"):
                at.segmented_control(key="progress_view").set_value(view)
                at = self._run(at)
                self.assertIn(translate(view, language), [e.value for e in at.subheader])

    def test_every_tab_renders_with_data(self):
        self._run()  # creates the dev profile
        profile_manager.log_climb(USER, "Boulder", "V3", "Sent", "2026-09-01")
        profile_manager.log_climb(USER, "Rope", "5.10a", "Flash", "2026-09-20")
        profile_manager.log_project(USER, "Boulder", "V6", "2026-09-20", route_name="Crux", notes="heel hook")
        at = self._run()
        at = self._tab(at, "📊 Progress")
        self.assertEqual(len(at.get("vega_lite_chart")), 3)  # pyramid, send styles, progression
        at = self._tab(at, "🎯 Projects")
        self.assertIn("🎉 SENT IT! (Graduate)", [b.label for b in at.button])
        for label in ["🏆 Leaderboard", "📱 Phone App", "💬 Help & report a problem", "📖 Guide & Reference"]:
            self._tab(at, label)

    def test_new_climber_progress_shows_one_next_step_not_empty_charts(self):
        at = self._tab(self._run(), "📊 Progress")
        self.assertEqual(len(at.get("vega_lite_chart")), 0)
        self.assertEqual([i.value for i in at.info],
                         ["No climbs logged yet. Use the Log a climb tab to log your first one."])
        self.assertEqual(next(m.value for m in at.metric if m.label == "Total Climbs Logged"), "0")

    def test_deleting_a_project_or_climb_needs_a_confirming_tap(self):
        self._run()  # creates the dev profile
        profile_manager.log_climb(USER, "Boulder", "V3", "Sent", "2026-09-01")
        profile_manager.log_project(USER, "Boulder", "V6", "2026-09-20", route_name="Crux")
        project_id = profile_manager.get_projects(USER)[0]["id"]
        climb_id = profile_manager.get_climbs(USER)[0]["id"]

        at = self._tab(self._run(), "🎯 Projects")
        labels = [b.label for b in at.button]
        # A single stray tap near "Add Attempt" can't delete: only the confirm button does.
        self.assertNotIn("🗑️ Delete", labels)
        self.assertEqual(at.button(key=f"del_proj_{project_id}").label, "Yes, delete it")
        at.button(key=f"del_proj_{project_id}").click()
        at = self._run(at)
        self.assertEqual(profile_manager.get_projects(USER), [])

        at = self._tab(at, "📊 Progress")
        self.assertNotIn("🗑️ Delete Climb", [b.label for b in at.button])
        self.assertEqual(at.button(key=f"delete_{climb_id}").label, "Yes, delete it")
        at.button(key=f"delete_{climb_id}").click()
        self._run(at)
        self.assertEqual(profile_manager.get_climbs(USER), [])

    def test_feature_crash_is_recorded_and_other_tabs_still_work(self):
        sent = []
        with mock.patch("harnesssync.notifications.send_email", side_effect=lambda **kw: sent.append(kw) or True), mock.patch("harnesssync.notifications.is_configured", return_value=True), mock.patch("harnesssync.ui.guide.render", side_effect=RuntimeError("secret boom")):
            at = self._run()
            self.assertEqual(sent, [])
            at = self._tab(at, "📖 Guide & Reference", allow_error=True)
            self.assertTrue(at.error)
            self.assertTrue(any("INC-" in call["body"] for call in sent))
            self.assertNotIn("secret boom", str(sent))
            at = self._tab(at, "💬 Help & report a problem")
            self.assertIn("Send report", [b.label for b in at.button])

    def test_report_submission_and_failed_validation_preserve_draft(self):
        from harnesssync.feedback_manager import load_feedback
        at = self._tab(self._run(), "💬 Help & report a problem")
        next(w for w in at.text_area if w.label.startswith("What happened")).set_value("My save button stopped working")
        self._button(at, "Send report").click()
        at = self._run(at)
        self.assertEqual(len(load_feedback(USER)), 1,
                         ([e.value for e in at.error], [w.value for w in at.warning]))
        self.assertTrue(any("HS-000001" in e.label for e in at.expander))
        next(w for w in at.text_area if w.label.startswith("What happened")).set_value("A second draft")
        self._button(at, "Send report").click()
        at = self._run(at)
        self.assertTrue(at.warning)
        self.assertEqual(next(w for w in at.text_area if w.label.startswith("What happened")).value, "A second draft")
        self.assertEqual(len(load_feedback(USER)), 1)

    def test_owner_reply_is_visible_to_reporter(self):
        from harnesssync.feedback_manager import submit_feedback, load_feedback
        submit_feedback(USER, "Guest", "Bug", 2, "Can't save a climb")
        owner = AppTest.from_string(
            "from harnesssync.ui.feedback import render\nrender('owner@example.com', 'Owner')",
            default_timeout=30,
        )
        owner.secrets["support"] = {"owner_emails": ["owner@example.com"]}
        owner.secrets["email"] = {}
        owner.run()
        self.assertEqual([e.value for e in owner.exception], [])
        self.assertIn("Prepare a fix with Codex Cloud", [e.label for e in owner.expander])
        brief = next(w for w in owner.text_area if w.label == "Review repair brief before sharing")
        self.assertIn("Can't save a climb", brief.value)
        next(w for w in owner.selectbox if w.label == "Report status").set_value("Investigating")
        next(w for w in owner.text_area if w.label == "Reply visible to the reporter").set_value("Checking this now.")
        self._button(owner, "Save status and reply").click().run()
        self.assertEqual([e.value for e in owner.exception], [])
        self.assertEqual(load_feedback(USER)[0]["status"], "Investigating")
        at = self._tab(self._run(), "💬 Help & report a problem")
        self.assertTrue(any(w.value == "Checking this now." for w in at.text))
        self.assertFalse(any(e.label == "Owner support dashboard" for e in at.expander))

    def test_charts_have_table_text_alternatives(self):
        """Altair renders to canvas, which assistive tech can't read. Every chart
        needs the same numbers available as a table, so don't let those drop out."""
        self._run()  # creates the dev profile
        profile_manager.log_climb(USER, "Boulder", "V3", "Sent", "2026-09-01")
        profile_manager.log_climb(USER, "Boulder", "V2", "Flash", "2026-09-10")
        at = self._run()
        at = self._tab(at, "📊 Progress")
        tables = [tuple(str(c) for c in df.value.columns) for df in at.dataframe]
        self.assertIn(("Grade", "Sends"), tables)                 # volume pyramid
        self.assertIn(("Send style", "Sends"), tables)            # style breakdown
        self.assertIn(
            ("Date", "Discipline", "Grade", "Status", "Difficulty rank"), tables
        )                                                         # grade progression

    def test_climb_editor_offers_only_sends_and_handles_future_dates(self):
        self._run()  # creates the dev profile
        profile_manager.log_climb(USER, "Boulder", "V3", "Sent", "2099-01-01")
        climb_id = profile_manager.get_climbs(USER)[0]["id"]
        at = self._run()  # a stored future date must not crash the date picker
        at = self._tab(at, "📊 Progress")
        self.assertEqual(at.selectbox(key=f"edit_status_{climb_id}").options, SENT_STATUSES)

    def test_climber_joins_a_gym_report_from_the_account_menu(self):
        from harnesssync import gym_report
        at = self._run()
        self.assertFalse(any(w.label == "Your gym" for w in at.selectbox))  # no pilot gyms yet
        with mock.patch("harnesssync.support_config.settings", return_value={"owner_emails": ["owner@example.com"]}):
            slug = gym_report.add_gym("owner@example.com", "Basalt Bouldering")
        at = self._run(at)
        next(w for w in at.selectbox if w.label == "Your gym").set_value(slug)
        next(w for w in at.checkbox if w.label == "Count my gym climbs in my gym's monthly report").check()
        self._button(at, "Save gym").click()
        at = self._run(at)
        self.assertEqual(gym_report.get_membership(USER)["gym_slug"], slug)

    def test_owner_builds_a_gym_report_and_others_cannot_see_it(self):
        owner = AppTest.from_string(
            "from harnesssync.ui.feedback import render\nrender('owner@example.com', 'Owner')",
            default_timeout=30,
        )
        owner.secrets["support"] = {"owner_emails": ["owner@example.com"]}
        owner.secrets["email"] = {}
        owner.run()
        next(w for w in owner.text_input if w.label == "Add a pilot gym").input("The Test Wall")
        self._button(owner, "Add gym").click().run()
        self.assertEqual([e.value for e in owner.exception], [])
        self.assertIn("Fewer than 3 climbers", " ".join(i.value for i in owner.info))
        self.assertTrue(any("wall report" in w.value for w in owner.text_area if w.label == "Email text to paste"))
        self.assertIn("https://harnesssync.onrender.com/?gym=the-test-wall", [c.value for c in owner.code])
        at = self._tab(self._run(), "💬 Help & report a problem")
        self.assertFalse(any(e.label == "Owner gym wall reports" for e in at.expander))

    def _pilot_gym(self, name="Basalt Bouldering"):
        from harnesssync import gym_report
        with mock.patch("harnesssync.support_config.settings", return_value={"owner_emails": ["owner@example.com"]}):
            return gym_report.add_gym("owner@example.com", name)

    def test_flyer_link_opens_log_with_the_gym_and_asks_before_joining(self):
        from harnesssync import gym_report
        slug = self._pilot_gym()
        at = AppTest.from_file(APP_PATH, default_timeout=30)
        at.secrets["auth"], at.secrets["email"], at.secrets["support"] = {}, {}, {}
        at.query_params["gym"] = slug
        at = self._run(at)
        self.assertEqual(at.tabs[0].label, "🧗 Log a climb")
        self.assertTrue(any("Climbing at Basalt Bouldering today?" in m.value for m in at.markdown))
        # Scanning alone never opts anyone in.
        self.assertIsNone(gym_report.get_membership(USER))
        self.assertEqual(next(w.value for w in at.text_input if w.label == "Gym or crag (optional)"), "Basalt Bouldering")
        self._button(at, "Count my climbs for Basalt Bouldering").click()
        at = self._run(at)
        self.assertEqual(gym_report.get_membership(USER)["gym_slug"], slug)
        self.assertTrue(any("Your gym climbs count" in s.value for s in at.success))

    def test_sign_in_screen_names_the_flyer_gym(self):
        self._pilot_gym("Rock & Roll Gym")
        at = AppTest.from_string("from harnesssync.ui.gym_reports import render_sign_in_banner\nrender_sign_in_banner()",
                                 default_timeout=30)
        at.query_params["gym"] = "rock-roll-gym"
        at.run()
        self.assertEqual([i.value for i in at.info],
                         ["Welcome, Rock & Roll Gym climbers! Sign in or create an account to start logging."])

    def test_flyer_link_can_be_dismissed_and_ignores_unknown_gyms(self):
        from harnesssync import gym_report
        slug = self._pilot_gym()
        at = AppTest.from_file(APP_PATH, default_timeout=30)
        at.secrets["auth"], at.secrets["email"], at.secrets["support"] = {}, {}, {}
        at.query_params["gym"] = slug
        at = self._run(at)
        self._button(at, "Not now").click()
        at = self._run(at)
        self.assertFalse(any(b.label == "Not now" for b in at.button))
        self.assertIsNone(gym_report.get_membership(USER))
        other = AppTest.from_file(APP_PATH, default_timeout=30)
        other.secrets["auth"], other.secrets["email"], other.secrets["support"] = {}, {}, {}
        other.query_params["gym"] = "no-such-gym"
        other = self._run(other)
        self.assertFalse(any(b.label == "Not now" for b in other.button))

    def test_first_climb_in_a_state_earns_its_stamp_and_themes_log(self):
        at = self._run()
        self.assertEqual(at.selectbox(key="quick_state").value, "")
        at.selectbox(key="quick_state").set_value("UT")
        self._button(at, "Save climb").click()
        at = self._run(at)
        self.assertEqual(profile_manager.get_climbs(USER)[0]["state"], "UT")
        self.assertTrue(any("New state stamp: Utah!" in t.value for t in at.toast))
        # Log now opens in Utah, with Utah's banner, and a repeat climb isn't a new stamp.
        self.assertEqual(at.selectbox(key="quick_state").value, "UT")
        self.assertTrue(any("Climbing in Utah" in h.proto.body for h in at.get("html")))
        self._button(at, "Save climb").click()
        at = self._run(at)
        self.assertFalse(any("New state stamp" in t.value for t in at.toast))
        at = self._tab(at, "📊 Progress")
        at.segmented_control(key="progress_view").set_value("Passport")
        at = self._run(at)
        self.assertEqual(next(m.value for m in at.metric if m.label == "States stamped"), "1 of 50")
        self.assertTrue(any("Latest stamp: Utah" in h.proto.body for h in at.get("html")))

    def test_flyer_gym_sets_the_state_for_its_climbers(self):
        from harnesssync import gym_report
        slug = self._pilot_gym("Sawtooth Wall")
        with mock.patch("harnesssync.support_config.settings", return_value={"owner_emails": ["owner@example.com"]}):
            gym_report.set_gym_state("owner@example.com", slug, "ID")
        at = AppTest.from_file(APP_PATH, default_timeout=30)
        at.secrets["auth"], at.secrets["email"], at.secrets["support"] = {}, {}, {}
        at.query_params["gym"] = slug
        at = self._run(at)
        self.assertEqual(at.selectbox(key="quick_state").value, "ID")
        self.assertTrue(any("Climbing in Idaho" in h.proto.body for h in at.get("html")))

    def test_passport_is_empty_for_a_new_climber(self):
        at = self._tab(self._run(), "📊 Progress")
        at.segmented_control(key="progress_view").set_value("Passport")
        at = self._run(at)
        self.assertEqual(next(m.value for m in at.metric if m.label == "States stamped"), "0 of 50")
        self.assertTrue(any("No stamps yet" in i.value for i in at.info))

    def test_logging_a_try_saves_how_high_it_got(self):
        at = self._run()
        at.pills(key="quick_status").set_value("Attempt")
        at = self._run(at)
        at.pills(key="quick_grade_Boulder").set_value("V5")
        at.pills(key="quick_high_point").set_value("Past the crux")
        self._button(at, "Save climb").click()
        at = self._run(at)
        project = profile_manager.get_projects(USER)[0]
        self.assertEqual((project["grade"], project["attempts"]), ("V5", 1))
        self.assertEqual(project["best_high_point"], "Past the crux")
        self.assertEqual(profile_manager.get_climbs(USER), [])
        # Sends don't ask how high you got.
        at.pills(key="quick_status").set_value("Flash")
        at = self._run(at)
        self.assertFalse(any(p.key == "quick_high_point" for p in at.pills))

        at = self._tab(at, "🎯 Projects")
        at.pills(key=f"att_hp_{project['id']}").set_value("Last move")
        self._button(at, "➕ Add Attempt (+1)").click()
        at = self._run(at)
        project = profile_manager.get_projects(USER)[0]
        self.assertEqual((project["attempts"], project["best_high_point"]), (2, "Last move"))
        self.assertIn("Past the crux → Last move", [c.value for c in at.caption])


if __name__ == "__main__":
    unittest.main()
