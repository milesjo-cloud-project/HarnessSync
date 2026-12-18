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

export type QueuedEntry = { id: string; entry: Entry; queuedAt: string };

export type Snapshot = {
  account?: string;
  language?: string;
  downloaded_at: string;
  climbs: Climb[];
  projects: Project[];
};

export type SyncResult = { acknowledged: string[]; snapshot: Snapshot };
