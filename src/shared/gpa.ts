// Shared GPA model + maths. Compiled for both the Node server and the browser.

export const GRADES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type Grade = (typeof GRADES)[number];

/** 5-point scale. */
export const GRADE_POINTS: Record<Grade, number> = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };
export const MAX_POINT = 5;
export const FIRST_CLASS_MIN = 4.5;
export const MAX_UNITS_PER_COURSE = 30;

export interface Course {
  id: string;
  code: string;
  title: string;
  units: number;
  /** null = result not out yet; excluded from GPA. */
  grade: Grade | null;
}

export interface Semester {
  id: string;
  name: string;
  courses: Course[];
}

export interface Year {
  id: string;
  name: string;
  semesters: Semester[];
}

export interface Profile {
  name: string;
  /** Total units required to graduate. */
  targetUnits: number;
}

export interface Store {
  version: 1;
  profile: Profile;
  years: Year[];
  updatedAt: string;
}

export interface Totals {
  gradedUnits: number;
  points: number;
  gpa: number;
  pendingUnits: number;
  registeredUnits: number;
  courseCount: number;
  gradedCount: number;
}

export function isGrade(v: unknown): v is Grade {
  return typeof v === 'string' && (GRADES as readonly string[]).includes(v);
}

export function totals(courses: readonly Course[]): Totals {
  let gradedUnits = 0;
  let points = 0;
  let pendingUnits = 0;
  let gradedCount = 0;
  for (const c of courses) {
    const units = Number.isFinite(c.units) && c.units > 0 ? c.units : 0;
    if (c.grade) {
      gradedUnits += units;
      points += units * GRADE_POINTS[c.grade];
      gradedCount++;
    } else {
      pendingUnits += units;
    }
  }
  return {
    gradedUnits,
    points,
    gpa: gradedUnits ? points / gradedUnits : 0,
    pendingUnits,
    registeredUnits: gradedUnits + pendingUnits,
    courseCount: courses.length,
    gradedCount,
  };
}

export const semesterCourses = (y: Year): Course[] => y.semesters.flatMap((s) => s.courses);
export const allCourses = (store: Store): Course[] => store.years.flatMap(semesterCourses);

/** Truncate (never round up) to 2dp, so 4.499 never shows as 4.50. */
export function trunc2(n: number): number {
  return Math.floor(n * 100 + 1e-7) / 100;
}

export function fmtGpa(n: number): string {
  return trunc2(n).toFixed(2);
}

export const DEGREE_CLASSES = [
  { key: 'first', name: 'First Class', short: '1st', min: 4.5 },
  { key: 'upper', name: 'Second Class Upper', short: '2:1', min: 3.5 },
  { key: 'lower', name: 'Second Class Lower', short: '2:2', min: 2.4 },
  { key: 'third', name: 'Third Class', short: '3rd', min: 1.5 },
  { key: 'pass', name: 'Pass', short: 'Pass', min: 1.0 },
  { key: 'fail', name: 'Below Pass', short: 'Fail', min: 0 },
] as const;
export type DegreeClass = (typeof DEGREE_CLASSES)[number];

export function classify(gpa: number): DegreeClass {
  const g = trunc2(gpa);
  return DEGREE_CLASSES.find((c) => g >= c.min) ?? DEGREE_CLASSES[DEGREE_CLASSES.length - 1];
}

export type OutlookStatus = 'no-data' | 'secured' | 'on-track' | 'reachable' | 'out-of-reach' | 'final';

export interface Outlook {
  status: OutlookStatus;
  /** Units still to be graded before reaching the graduation target. */
  remainingUnits: number;
  /** Average GP needed across remaining units to finish on exactly 4.50. */
  requiredAvg: number | null;
  /** CGPA minus 4.50 (negative = below first class). */
  cushion: number;
  /** CGPA if every remaining unit is an A. */
  bestPossible: number;
}

export function firstClassOutlook(t: Totals, targetUnits: number): Outlook {
  const remainingUnits = Math.max(0, targetUnits - t.gradedUnits);
  const finalUnits = t.gradedUnits + remainingUnits;
  const bestPossible = finalUnits ? (t.points + remainingUnits * MAX_POINT) / finalUnits : MAX_POINT;
  const cushion = t.gpa - FIRST_CLASS_MIN;

  if (!t.gradedUnits) {
    return { status: 'no-data', remainingUnits, requiredAvg: FIRST_CLASS_MIN, cushion: 0, bestPossible };
  }
  if (remainingUnits === 0) {
    return { status: 'final', remainingUnits, requiredAvg: null, cushion, bestPossible };
  }
  const requiredAvg = (FIRST_CLASS_MIN * finalUnits - t.points) / remainingUnits;
  let status: OutlookStatus;
  if (requiredAvg <= 0) status = 'secured';
  else if (requiredAvg > MAX_POINT) status = 'out-of-reach';
  else if (trunc2(t.gpa) >= FIRST_CLASS_MIN) status = 'on-track';
  else status = 'reachable';
  return { status, remainingUnits, requiredAvg, cushion, bestPossible };
}

export interface TimelinePoint {
  label: string;
  title: string;
  gpa: number;
  cgpa: number;
  units: number;
}

/** One point per semester that has at least one graded course, in order. */
export function timeline(store: Store): TimelinePoint[] {
  const out: TimelinePoint[] = [];
  let cu = 0;
  let cp = 0;
  store.years.forEach((y, yi) =>
    y.semesters.forEach((s, si) => {
      const t = totals(s.courses);
      if (!t.gradedUnits) return;
      cu += t.gradedUnits;
      cp += t.points;
      out.push({
        label: `Y${yi + 1} S${si + 1}`,
        title: `${y.name} · ${s.name}`,
        gpa: t.gpa,
        cgpa: cp / cu,
        units: t.gradedUnits,
      });
    }),
  );
  return out;
}

export function summarize(store: Store) {
  const t = totals(allCourses(store));
  const outlook = firstClassOutlook(t, store.profile.targetUnits);
  return {
    cgpa: trunc2(t.gpa),
    degreeClass: t.gradedUnits ? classify(t.gpa).name : null,
    gradedUnits: t.gradedUnits,
    pendingUnits: t.pendingUnits,
    points: t.points,
    targetUnits: store.profile.targetUnits,
    firstClass: {
      status: outlook.status,
      remainingUnits: outlook.remainingUnits,
      requiredAvg: outlook.requiredAvg === null ? null : Number(outlook.requiredAvg.toFixed(2)),
      bestPossible: trunc2(outlook.bestPossible),
    },
  };
}
