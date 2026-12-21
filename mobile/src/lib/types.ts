// Shapes of the data the HarnessSync server sends and accepts.
// They mirror the climbs and projects tables in harnesssync/db_store.py.

export type Climb = {
  id: number;
  date: string; // YYYY-MM-DD
  discipline: string;
  grade: string;
  status: string;
  route_name: string;
  location: string;
  environment: string;
  angle: string;
  hold_type: string;
  notes: string;
  state: string; // two-letter US state, or ""
};

export type Project = {
  id: number;
  date: string;
  discipline: string;
  grade: string;
  route_name: string;
  location: string;
  environment: string;
  angle: string;
  hold_type: string;
  attempts: number;
  notes: string;
  state: string;
  // Sent by /api/v1/sync; missing in older downloads and sample data.
  tries_logged?: number;
  best_high_point?: string;
};

/** One climb as the phone queues it. The server takes exactly these fields. */
export type Entry = {
  discipline: string;
  grade: string;
  status: string;
  date: string;
  route_name: string;
  location: string;
  environment: string;
  angle: string;
  hold_type: string;
  notes: string;
};

/** A queued change. Climbs are new log entries; tries and sends act on a synced project. */
export type QueuedClimb = { id: string; type?: 'climb'; entry: Entry; queuedAt: string };
export type QueuedTry = { id: string; type: 'try'; project_id: number; date: string; high_point: string; queuedAt: string };
export type QueuedSend = { id: string; type: 'send'; project_id: number; date: string; status: string; queuedAt: string };
export type QueuedChange = QueuedClimb | QueuedTry | QueuedSend;
/** Older name, kept so a queue saved by an earlier build still loads (it had climbs only). */
export type QueuedEntry = QueuedClimb;

export type Account = { display_name: string; language: string; show_on_leaderboard: boolean };

export type Snapshot = {
  // The account's display details from /api/v1; older downloads had a plain id here.
  account?: Account | string;
  language?: string;
  downloaded_at: string;
  climbs: Climb[];
  projects: Project[];
};

export type SyncResult = {
  acknowledged: string[];
  skipped: { id: string; reason: string }[];
  alerts: string[];
  snapshot: Snapshot;
};

/** What every sign-in returns. A brand-new account has no profile yet: account is
 * null, needs_profile is true, and the phone asks for a climber name next. */
export type SignIn = {
  token: string;
  expires_at: string;
  account: Account | null;
  needs_profile: boolean;
  suggested_name: string;
};
