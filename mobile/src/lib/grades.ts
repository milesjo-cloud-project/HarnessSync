// Generated from harnesssync/grades.py by mobile/scripts/build-shared.py. Do not edit by hand.
// Both scales run easiest to hardest, so a grade's index is its difficulty rank.

export const YDS_GRADES = ["5.0", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "5.10a", "5.10b", "5.10c", "5.10d", "5.11a", "5.11b", "5.11c", "5.11d", "5.12a", "5.12b", "5.12c", "5.12d", "5.13a", "5.13b", "5.13c", "5.13d", "5.14a", "5.14b", "5.14c", "5.14d", "5.15a", "5.15b", "5.15c", "5.15d"] as const;
export const V_GRADES = ["VB", "V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10", "V11", "V12", "V13", "V14", "V15", "V16", "V17"] as const;

export type Discipline = 'Boulder' | 'Rope';
export const DISCIPLINES: Discipline[] = ['Boulder', 'Rope'];
export const GRADES_BY_DISCIPLINE: Record<Discipline, readonly string[]> = { Boulder: V_GRADES, Rope: YDS_GRADES };

export const SEND_STATUSES = ["Onsight", "Flash", "Redpoint", "Sent", "Project", "Attempt"] as const;
export type SendStatus = (typeof SEND_STATUSES)[number];
// Only these count toward best grades and the pyramid.
export const SENT_STATUSES: readonly string[] = ["Onsight", "Flash", "Redpoint", "Sent"];
export const PROJECT_STATUSES: readonly string[] = ["Project", "Attempt"];
export const HIGH_POINTS = ["First moves", "Halfway", "Past the crux", "Last move"] as const;
export const ENVIRONMENTS = ["Gym", "Outdoor"] as const;
export const WALL_ANGLES = ["Slab", "Vertical", "Overhang", "Roof"] as const;
export const HOLD_TYPES = ["Crimps", "Slopers", "Jugs", "Pinches", "Pockets", "Mixed"] as const;

// Field limits the server enforces (harnesssync/profile_manager.py).
export const ROUTE_MAX = 80;
export const LOCATION_MAX = 80;
export const NOTES_MAX = 500;

/** Difficulty rank within the discipline's scale; -1 for an unknown grade. */
export function gradeRank(discipline: string, grade: string): number {
  const scale = GRADES_BY_DISCIPLINE[discipline as Discipline];
  return scale ? scale.indexOf(grade) : -1;
}
