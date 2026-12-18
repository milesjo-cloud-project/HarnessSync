"""Copy the shared climbing tables from the Python app into the mobile app.

Grades, statuses and the 50-state passport table live in harnesssync/grades.py
and harnesssync/states.py. The phone app needs the same lists so it sends only
values the server accepts. Run from the repo root after changing either file:

    python mobile/scripts/build-shared.py          # rewrite the TypeScript copies
    python mobile/scripts/build-shared.py --check  # fail if they are out of date
"""

import ast
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from harnesssync.grades import (  # noqa: E402
    ENVIRONMENTS, HIGH_POINTS, HOLD_TYPES, PROJECT_STATUSES, SEND_STATUSES,
    SENT_STATUSES, V_GRADES, WALL_ANGLES, YDS_GRADES,
)
from harnesssync.states import MAP_COLS, MAP_ROWS, STATES  # noqa: E402

OUT = ROOT / "mobile" / "src" / "lib"


def _limits():
    """Read the field limits without importing profile_manager (and its database deps)."""
    tree = ast.parse((ROOT / "harnesssync" / "profile_manager.py").read_text(encoding="utf-8"))
    found = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            if node.targets[0].id in {"ROUTE_MAX", "LOCATION_MAX", "NOTES_MAX"}:
                found[node.targets[0].id] = ast.literal_eval(node.value)
    return found["ROUTE_MAX"], found["LOCATION_MAX"], found["NOTES_MAX"]


ROUTE_MAX, LOCATION_MAX, NOTES_MAX = _limits()


def _list(values):
    return json.dumps(list(values), ensure_ascii=False)


def grades_ts():
    return f"""// Generated from harnesssync/grades.py by mobile/scripts/build-shared.py. Do not edit by hand.
// Both scales run easiest to hardest, so a grade's index is its difficulty rank.

export const YDS_GRADES = {_list(YDS_GRADES)} as const;
export const V_GRADES = {_list(V_GRADES)} as const;

export type Discipline = 'Boulder' | 'Rope';
export const DISCIPLINES: Discipline[] = ['Boulder', 'Rope'];
export const GRADES_BY_DISCIPLINE: Record<Discipline, readonly string[]> = {{ Boulder: V_GRADES, Rope: YDS_GRADES }};

export const SEND_STATUSES = {_list(SEND_STATUSES)} as const;
export type SendStatus = (typeof SEND_STATUSES)[number];
// Only these count toward best grades and the pyramid.
export const SENT_STATUSES: readonly string[] = {_list(SENT_STATUSES)};
export const PROJECT_STATUSES: readonly string[] = {_list(PROJECT_STATUSES)};
export const HIGH_POINTS = {_list(HIGH_POINTS)} as const;
export const ENVIRONMENTS = {_list(ENVIRONMENTS)} as const;
export const WALL_ANGLES = {_list(WALL_ANGLES)} as const;
export const HOLD_TYPES = {_list(HOLD_TYPES)} as const;

// Field limits the server enforces (harnesssync/profile_manager.py).
export const ROUTE_MAX = {ROUTE_MAX};
export const LOCATION_MAX = {LOCATION_MAX};
export const NOTES_MAX = {NOTES_MAX};

/** Difficulty rank within the discipline's scale; -1 for an unknown grade. */
export function gradeRank(discipline: string, grade: string): number {{
  const scale = GRADES_BY_DISCIPLINE[discipline as Discipline];
  return scale ? scale.indexOf(grade) : -1;
}}
"""


def states_ts():
    rows = []
    for code, t in sorted(STATES.items(), key=lambda kv: (kv[1].row, kv[1].col)):
        rows.append(
            f"  {code}: {{ name: {json.dumps(t.name)}, tagline: {json.dumps(t.tagline, ensure_ascii=False)}, "
            f"emblem: {json.dumps(t.emblem, ensure_ascii=False)}, color: '{t.color}', accent: '{t.accent}', "
            f"row: {t.row}, col: {t.col} }},"
        )
    body = "\n".join(rows)
    return f"""// Generated from harnesssync/states.py by mobile/scripts/build-shared.py. Do not edit by hand.

export type StateTheme = {{
  name: string;
  tagline: string;
  emblem: string;
  color: string; // dark enough for white text
  accent: string;
  row: number; // tile position on the passport map
  col: number;
}};

export const MAP_ROWS = {MAP_ROWS};
export const MAP_COLS = {MAP_COLS};

export const STATES: Record<string, StateTheme> = {{
{body}
}};
"""


FILES = {"grades.ts": grades_ts, "states.ts": states_ts}


def main(argv):
    check = "--check" in argv
    stale = []
    for name, build in FILES.items():
        path = OUT / name
        text = build()
        if check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(name)
        else:
            path.write_text(text, encoding="utf-8")
    if stale:
        print("Out of date: " + ", ".join(stale) + ". Run python mobile/scripts/build-shared.py")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
