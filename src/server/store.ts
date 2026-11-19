import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isGrade, MAX_UNITS_PER_COURSE, type Course, type Semester, type Store, type Year } from '../shared/gpa.js';
import { createSeed } from './seed.js';

export class ValidationError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, field: string, max: number): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new ValidationError(`${field} must be text`);
  return v.slice(0, max);
}

function list(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v)) throw new ValidationError(`${field} must be a list`);
  return v;
}

function id(v: unknown): string {
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : randomUUID();
}

function obj(v: unknown, field: string): Obj {
  if (!isObj(v)) throw new ValidationError(`${field} must be an object`);
  return v;
}

function validateCourse(v: unknown, field: string): Course {
  const c = obj(v, field);
  const units = Number(c.units);
  if (!Number.isFinite(units) || units < 0 || units > MAX_UNITS_PER_COURSE) {
    throw new ValidationError(`${field}.units must be between 0 and ${MAX_UNITS_PER_COURSE}`);
  }
  if (c.grade !== null && c.grade !== undefined && !isGrade(c.grade)) {
    throw new ValidationError(`${field}.grade must be A–F or empty`);
  }
  return {
    id: id(c.id),
    code: text(c.code, `${field}.code`, 20),
    title: text(c.title, `${field}.title`, 120),
    units: Math.round(units),
    grade: isGrade(c.grade) ? c.grade : null,
  };
}

function validateSemester(v: unknown, field: string, index: number): Semester {
  const s = obj(v, field);
  return {
    id: id(s.id),
    name: text(s.name, `${field}.name`, 60) || `Semester ${index + 1}`,
    courses: list(s.courses, `${field}.courses`).map((c, i) => validateCourse(c, `${field}.courses[${i}]`)),
  };
}

function validateYear(v: unknown, field: string, index: number): Year {
  const y = obj(v, field);
  return {
    id: id(y.id),
    name: text(y.name, `${field}.name`, 60) || `Year ${index + 1}`,
    semesters: list(y.semesters, `${field}.semesters`).map((s, i) =>
      validateSemester(s, `${field}.semesters[${i}]`, i),
    ),
  };
}

/** Accepts untrusted JSON and returns a clean Store, or throws ValidationError. */
export function validateStore(input: unknown): Store {
  const root = obj(input, 'body');
  const profile = isObj(root.profile) ? root.profile : {};
  const target = Number(profile.targetUnits ?? 86);
  if (!Number.isFinite(target) || target < 1 || target > 1000) {
    throw new ValidationError('profile.targetUnits must be between 1 and 1000');
  }
  return {
    version: 1,
    profile: { name: text(profile.name, 'profile.name', 80), targetUnits: Math.round(target) },
    years: list(root.years, 'years').map((y, i) => validateYear(y, `years[${i}]`, i)),
    updatedAt: typeof root.updatedAt === 'string' ? root.updatedAt : new Date().toISOString(),
  };
}

/** Reads/writes data/results.json. Writes are serialized, atomic, and keep one backup. */
export class ResultsFile {
  readonly file: string;
  readonly backup: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    this.file = path.join(dir, 'results.json');
    this.backup = path.join(dir, 'results.backup.json');
  }

  async load(): Promise<Store> {
    if (!existsSync(this.file)) {
      const seed = createSeed();
      await this.save(seed);
      return seed;
    }
    const raw = await readFile(this.file, 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(
        `data/results.json is not valid JSON. Fix it by hand or copy data/results.backup.json over it.`,
      );
    }
    return validateStore(parsed);
  }

  save(store: Store): Promise<Store> {
    const run = this.queue.then(() => this.write(store));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(store: Store): Promise<Store> {
    await mkdir(this.dir, { recursive: true });
    const next: Store = { ...store, updatedAt: new Date().toISOString() };
    const json = JSON.stringify(next, null, 2) + '\n';
    if (existsSync(this.file)) await copyFile(this.file, this.backup).catch(() => undefined);
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, json, 'utf8');
    try {
      await rename(tmp, this.file);
    } catch {
      // OneDrive / antivirus can briefly lock the target on Windows; fall back to a direct write.
      await writeFile(this.file, json, 'utf8');
    }
    return next;
  }
}
