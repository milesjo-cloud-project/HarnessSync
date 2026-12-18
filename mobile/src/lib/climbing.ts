// Climbing logic shared by the screens: validating a new entry the way the
// server does, and working out progress and passport stamps from the log.
// Pure functions only, so they run in tests without React Native.

import {
  ENVIRONMENTS, GRADES_BY_DISCIPLINE, HOLD_TYPES, LOCATION_MAX, NOTES_MAX, PROJECT_STATUSES,
  ROUTE_MAX, SEND_STATUSES, SENT_STATUSES, WALL_ANGLES, gradeRank, type Discipline,
} from './grades.ts';
import { STATES, type StateTheme } from './states.ts';
import type { Climb, Entry, Project, QueuedChange } from './types.ts';

/** Today's date on this phone as YYYY-MM-DD (local time, like a climber reads it). */
export function localDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function shiftDate(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

export const isSent = (status: string) => SENT_STATUSES.includes(status);
export const isProjectStatus = (status: string) => PROJECT_STATUSES.includes(status);

/**
 * The same checks as _validate in harnesssync/offline_manager.py. The server
 * rejects a whole batch for one bad entry, so the phone refuses it up front.
 * Returns a message for the climber, or null when the entry is fine.
 */
export function entryProblem(entry: Entry, today: string = localDate()): string | null {
  if (!(entry.discipline in GRADES_BY_DISCIPLINE)) return 'Pick boulder or rope.';
  if (!GRADES_BY_DISCIPLINE[entry.discipline as Discipline].includes(entry.grade)) return 'Pick a grade.';
  if (!(SEND_STATUSES as readonly string[]).includes(entry.status)) return 'Pick how it went.';
  if (!(ENVIRONMENTS as readonly string[]).includes(entry.environment)) return 'Pick gym or outdoor.';
  if (!(WALL_ANGLES as readonly string[]).includes(entry.angle)) return 'Pick the wall angle.';
  if (!(HOLD_TYPES as readonly string[]).includes(entry.hold_type)) return 'Pick the hold type.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || shiftDate(entry.date, 0) !== entry.date) return 'That date is not valid.';
  if (entry.date > shiftDate(today, 1)) return "That date hasn't happened yet.";
  if (entry.route_name.length > ROUTE_MAX) return `Keep the route name under ${ROUTE_MAX} characters.`;
  if (entry.location.length > LOCATION_MAX) return `Keep the location under ${LOCATION_MAX} characters.`;
  if (entry.notes.length > NOTES_MAX) return `Keep notes under ${NOTES_MAX} characters.`;
  return null;
}

/** Climbs including ones still waiting to sync (shown with pending: true). */
export type ShownClimb = Climb & { pending?: boolean; key: string };
export type ShownProject = Project & { pending?: boolean; key: string };

export function withQueued(climbs: Climb[], projects: Project[], queue: QueuedChange[]) {
  const shownClimbs: ShownClimb[] = climbs.map((c) => ({ ...c, key: `c${c.id}` }));
  let shownProjects: ShownProject[] = projects.map((p) => ({ ...p, key: `p${p.id}` }));
  for (const change of queue) {
    if (change.type === 'try') {
      shownProjects = shownProjects.map((p) => (p.id === change.project_id
        ? { ...p, attempts: p.attempts + 1, pending: true } : p));
    } else if (change.type === 'send') {
      const project = shownProjects.find((p) => p.id === change.project_id);
      if (!project) continue;
      shownProjects = shownProjects.filter((p) => p !== project);
      const { attempts: _a, tries_logged: _t, best_high_point: _b, key: _k, pending: _p, ...fields } = project;
      shownClimbs.unshift({ ...fields, id: -1, date: change.date, status: change.status, key: change.id, pending: true });
    } else {
      const base = { ...change.entry, id: -1, state: '', key: change.id, pending: true };
      if (isProjectStatus(change.entry.status)) {
        const { status: _status, ...rest } = base;
        shownProjects.unshift({ ...rest, attempts: 1 });
      } else {
        shownClimbs.unshift(base);
      }
    }
  }
  const newest = (a: { date: string }, b: { date: string }) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  return { climbs: shownClimbs.sort(newest), projects: shownProjects };
}

/** A project the server knows about (not one still waiting to sync), so tries and sends can name it. */
export const isSynced = (project: { id: number }) => project.id > 0;

/** What a queued change says, for the Account screen's "Waiting to sync" list. */
export function describeChange(change: QueuedChange, projects: Project[]): string {
  if (change.type === 'try' || change.type === 'send') {
    const project = projects.find((p) => p.id === change.project_id);
    const name = project ? project.route_name || project.grade : 'a project';
    return change.type === 'try'
      ? `Try on ${name}${change.high_point ? ` (${change.high_point.toLowerCase()})` : ''}`
      : `${name} sent (${change.status.toLowerCase()})`;
  }
  return `${change.entry.grade} ${change.entry.status.toLowerCase()}`;
}

export function bestGrade(climbs: Climb[], discipline: Discipline): string | null {
  let best: string | null = null;
  let rank = -1;
  for (const c of climbs) {
    if (c.discipline !== discipline || !isSent(c.status)) continue;
    const r = gradeRank(discipline, c.grade);
    if (r > rank) {
      rank = r;
      best = c.grade;
    }
  }
  return best;
}

/** Sends per grade, easiest to hardest, from the lowest sent grade to the highest. */
export function pyramid(climbs: Climb[], discipline: Discipline): { grade: string; count: number }[] {
  const scale = GRADES_BY_DISCIPLINE[discipline];
  const counts = new Array(scale.length).fill(0);
  for (const c of climbs) {
    if (c.discipline !== discipline || !isSent(c.status)) continue;
    const r = gradeRank(discipline, c.grade);
    if (r >= 0) counts[r] += 1;
  }
  const first = counts.findIndex((n) => n > 0);
  if (first < 0) return [];
  const last = counts.length - 1 - [...counts].reverse().findIndex((n) => n > 0);
  return scale.slice(first, last + 1).map((grade, i) => ({ grade, count: counts[first + i] }));
}

/** Total sends and days with at least one send (the web app counts days the same way). */
export function totals(climbs: Climb[]) {
  const sends = climbs.filter((c) => isSent(c.status));
  return { sends: sends.length, days: new Set(sends.map((c) => c.date)).size };
}

export function sendStyles(climbs: Climb[], discipline?: Discipline) {
  const counts: Record<string, number> = {};
  for (const status of SENT_STATUSES) counts[status] = 0;
  for (const c of climbs) {
    if (discipline && c.discipline !== discipline) continue;
    if (isSent(c.status)) counts[c.status] += 1;
  }
  return SENT_STATUSES.map((status) => ({ status, count: counts[status] }));
}

export type Stamp = StateTheme & { code: string; earnedOn: string };

/**
 * One stamp per state with a climb or project there, dated by the first one,
 * oldest first. Same rule as earned_stamps in harnesssync/stamps.py: a try
 * counts, unknown states and future dates are skipped.
 */
export function earnedStamps(history: { state?: string; date: string }[], today: string = localDate()): Stamp[] {
  const first: Record<string, string> = {};
  for (const item of history) {
    const code = (item.state ?? '').trim().toUpperCase();
    if (!STATES[code] || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || item.date > today) continue;
    if (!first[code] || item.date < first[code]) first[code] = item.date;
  }
  return Object.entries(first)
    .sort(([a, da], [b, db]) => (da === db ? STATES[a].name.localeCompare(STATES[b].name) : da < db ? -1 : 1))
    .map(([code, earnedOn]) => ({ code, earnedOn, ...STATES[code] }));
}

/** The grade and place a climber used last, so the next log starts there. */
export function lastUsed(climbs: Climb[], discipline: Discipline) {
  const last = climbs.find((c) => c.discipline === discipline);
  return { grade: last?.grade, location: last?.location ?? '' };
}

export function formatDay(day: string, today: string = localDate()): string {
  if (day === today) return 'Today';
  if (day === shiftDate(today, -1)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const sameYear = today.startsWith(String(y));
  return `${months[m - 1]} ${d}${sameYear ? '' : `, ${y}`}`;
}
