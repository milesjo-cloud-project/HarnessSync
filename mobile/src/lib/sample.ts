// Made-up climbs for "Explore with sample climbs". They stay on the phone and
// are never sent to HarnessSync.

import { shiftDate } from './climbing.ts';
import type { Climb, Project, Snapshot } from './types.ts';

type Row = [daysAgo: number, discipline: string, grade: string, status: string, route: string,
  location: string, angle: string, holds: string, state: string, environment?: string];

const CLIMBS: Row[] = [
  [0, 'Boulder', 'V4', 'Flash', 'Blue crimp line', 'The Rock Gym', 'Overhang', 'Crimps', 'ID'],
  [0, 'Boulder', 'V3', 'Sent', '', 'The Rock Gym', 'Vertical', 'Jugs', 'ID'],
  [0, 'Boulder', 'V5', 'Redpoint', 'Purple roof', 'The Rock Gym', 'Roof', 'Pinches', 'ID'],
  [3, 'Rope', '5.10b', 'Onsight', 'Lap 4 arete', 'The Rock Gym', 'Vertical', 'Mixed', 'ID'],
  [3, 'Boulder', 'V2', 'Flash', '', 'The Rock Gym', 'Slab', 'Slopers', 'ID'],
  [3, 'Boulder', 'V4', 'Sent', 'Yellow tension', 'The Rock Gym', 'Overhang', 'Pockets', 'ID'],
  [9, 'Rope', '5.11a', 'Redpoint', 'Sunset Arete', 'City of Rocks', 'Vertical', 'Crimps', 'ID', 'Outdoor'],
  [9, 'Rope', '5.9', 'Onsight', 'Warmup Crack', 'City of Rocks', 'Slab', 'Jugs', 'ID', 'Outdoor'],
  [16, 'Boulder', 'V3', 'Flash', '', 'Momentum', 'Vertical', 'Crimps', 'UT'],
  [16, 'Boulder', 'V1', 'Sent', '', 'Momentum', 'Slab', 'Slopers', 'UT'],
  [24, 'Rope', '5.10a', 'Sent', 'Red 12', 'Momentum', 'Overhang', 'Jugs', 'UT'],
  [31, 'Boulder', 'V2', 'Sent', '', 'The Rock Gym', 'Vertical', 'Mixed', 'ID'],
  [40, 'Boulder', 'V0', 'Flash', '', 'Bouldering Project', 'Slab', 'Jugs', 'WA'],
];

const PROJECTS: Row[] = [
  [1, 'Boulder', 'V6', 'Project', 'Black dyno problem', 'The Rock Gym', 'Overhang', 'Slopers', 'ID'],
  [9, 'Rope', '5.11c', 'Project', 'Thin Line', 'City of Rocks', 'Vertical', 'Crimps', 'ID', 'Outdoor'],
];

export function sampleSnapshot(today: string): Snapshot {
  const fields = ([days, discipline, grade, status, route, location, angle, holds, state, env]: Row, id: number) => ({
    id, date: shiftDate(today, -days), discipline, grade, status, route_name: route, location,
    environment: env ?? 'Gym', angle, hold_type: holds, notes: '', state,
  });
  const climbs: Climb[] = CLIMBS.map((row, i) => fields(row, 100 + i));
  const projects: Project[] = PROJECTS.map((row, i) => {
    const { status: _status, ...rest } = fields(row, 200 + i);
    return { ...rest, attempts: i === 0 ? 7 : 3 };
  });
  return { downloaded_at: new Date().toISOString(), climbs, projects };
}
