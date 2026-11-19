import { randomUUID } from 'node:crypto';
import type { Course, Grade, Semester, Store, Year } from '../shared/gpa.js';

// Initial results, written to data/results.json the first time the server runs.
// After that, the JSON file is the source of truth; this seed is never used again.

const course = (code: string, title: string, units: number, grade: Grade | null = null): Course => ({
  id: randomUUID(),
  code,
  title,
  units,
  grade,
});

const semester = (name: string, courses: Course[]): Semester => ({ id: randomUUID(), name, courses });
const year = (name: string, semesters: Semester[]): Year => ({ id: randomUUID(), name, semesters });

export function createSeed(): Store {
  return {
    version: 1,
    profile: { name: '', targetUnits: 86 },
    updatedAt: new Date().toISOString(),
    years: [
      year('Year 1', [
        semester('First Semester', [
          course('CHM 211', 'Basic Inorganic Chem I', 2, 'A'),
          course('CHM 212', 'Basic Physical Chem I', 2, 'B'),
          course('CHM 213', 'Basic Organic Chemistry', 3, 'A'),
          course('CHM 214', 'Experimental Chem II', 2, 'A'),
          course('FRE 139', 'French for Science I', 2, 'B'),
          course('MAT 237', 'Mathematics for Non-Majors I', 2, 'A'),
          course('PHS 214', 'Modern Physics I', 2, 'B'),
          course('PHS 216', 'Electronics I', 2, 'C'),
        ]),
        semester('Second Semester', [
          course('CHM 221', 'Basic Inorganic Chem II', 2, 'A'),
          course('CHM 222', 'Basic Physical Chem II', 2, 'A'),
          course('CHM 223', 'Experimental Chem III', 2, 'B'),
          course('CSC 120', 'Computer Problem Solving', 3, 'C'),
          course('FRE 164', 'French for Science II', 2, 'C'),
          course('MAT 102', 'Calculus', 3, 'A'),
          course('MAT 247', 'Mathematics for Non-Majors II', 2, 'C'),
          course('ZLY 222', 'Man and the Environment', 2, 'A'),
        ]),
      ]),
      year('Year 2', [
        semester('First Semester', [
          course('CHM 315', '', 2, 'A'),
          course('CHM 316', '', 2, 'B'),
          course('CHM 317', '', 2, 'A'),
          course('CHM 331', '', 2, 'C'),
          course('CHM 332', '', 2, 'A'),
          course('CHM 333', '', 2, 'A'),
          course('CHM 334', '', 2, 'A'),
          course('FSC 311', '', 2, 'A'),
          course('ICH 311', '', 2, 'B'),
        ]),
        semester('Second Semester', [
          course('SIW', '', 3),
          course('CHM 322', '', 3),
          course('CHM 321', '', 2),
          course('CHM 323', '', 2),
          course('CHM 324', '', 2),
          course('MSB 222', '', 2),
          course('STA 222', '', 2),
        ]),
      ]),
      year('Year 3', [
        semester('First Semester', [
          course('CHM 431', '', 3),
          course('CHM 432', '', 3),
          course('CHM 433', '', 3),
          course('CHM 434', '', 3),
          course('CHM 436', '', 2),
          course('CHM 318', '', 2),
        ]),
        semester('Second Semester', []),
      ]),
    ],
  };
}
