import {
  FIRST_CLASS_MIN,
  GRADE_POINTS,
  GRADES,
  MAX_UNITS_PER_COURSE,
  allCourses,
  classify,
  firstClassOutlook,
  fmtGpa,
  isGrade,
  semesterCourses,
  timeline,
  totals,
  trunc2,
  type Course,
  type Semester,
  type Store,
  type TimelinePoint,
  type Year,
} from '../shared/gpa.js';

// ───────────────────────── helpers ─────────────────────────

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value' || k === 'type') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
};

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return wrap.firstElementChild as SVGSVGElement;
}

const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const $ = <T extends Element = HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
const bindAll = (key: string, text: string) =>
  document.querySelectorAll<HTMLElement>(`[data-bind="${key}"]`).forEach((el) => (el.textContent = text));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ───────────────────────── state ─────────────────────────

let store: Store;

const refs = {
  years: new Map<string, { gpa: HTMLElement; units: HTMLElement }>(),
  sems: new Map<string, { gpa: HTMLElement; units: HTMLElement; points: HTMLElement; status: HTMLElement }>(),
  rows: new Map<string, { row: HTMLElement; pts: HTMLElement }>(),
};

const COLLAPSE_KEY = 'cgpa.collapsed';
const collapsed = new Set<string>(
  (() => {
    try {
      return JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  })(),
);
const persistCollapsed = () => {
  try {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed]));
  } catch {
    /* storage unavailable — fine */
  }
};

// ───────────────────────── saving ─────────────────────────

type SaveState = 'saved' | 'pending' | 'saving' | 'error';
let saveTimer: number | undefined;
let dirty = false;
let inFlight: Promise<void> | null = null;

function setSave(state: SaveState, detail?: string) {
  const label =
    state === 'saved'
      ? `Saved${detail ? ` · ${new Date(detail).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`
      : state === 'pending'
        ? 'Unsaved changes'
        : state === 'saving'
          ? 'Saving…'
          : `Not saved — ${detail ?? 'server offline'}`;
  document.querySelectorAll<HTMLElement>('[data-save]').forEach((el) => {
    el.dataset.state = state;
    el.querySelector('.save-text')!.textContent = label;
    el.title = state === 'error' ? 'Changes will retry automatically. Is the server still running?' : 'data/results.json';
  });
}

function changed() {
  dirty = true;
  setSave('pending');
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void flush(), 500);
  refresh();
}

async function flush(keepalive = false): Promise<void> {
  window.clearTimeout(saveTimer);
  if (inFlight) await inFlight;
  if (!dirty) return;
  dirty = false;
  setSave('saving');
  inFlight = (async () => {
    try {
      const res = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(store),
        keepalive,
      });
      const body = (await res.json().catch(() => ({}))) as { updatedAt?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      if (body.updatedAt) store.updatedAt = body.updatedAt;
      setSave(dirty ? 'pending' : 'saved', body.updatedAt);
    } catch (e) {
      dirty = true;
      setSave('error', e instanceof TypeError ? 'server offline' : (e as Error).message);
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => void flush(), 4000);
    }
  })();
  await inFlight;
  inFlight = null;
}

// ───────────────────────── undo + toast ─────────────────────────

let toastTimer: number | undefined;

function toast(message: string, undo?: () => void) {
  const el = $('#toast');
  el.replaceChildren(h('span', {}, message));
  if (undo) {
    el.append(
      h('button', {
        type: 'button',
        onclick: () => {
          undo();
          el.classList.remove('show');
        },
      }, 'Undo'),
    );
  }
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 6000);
}

/** Run a destructive change with an Undo toast. */
function withUndo(message: string, mutate: () => void) {
  const snapshot = JSON.stringify(store);
  mutate();
  render();
  changed();
  toast(message, () => {
    store = JSON.parse(snapshot) as Store;
    render();
    changed();
  });
}

// ───────────────────────── mutations ─────────────────────────

const newCourse = (): Course => ({ id: uid(), code: '', title: '', units: 2, grade: null });
const semName = (i: number) => (i === 0 ? 'First Semester' : i === 1 ? 'Second Semester' : `Semester ${i + 1}`);

function addCourse(sem: Semester, focus = true) {
  const c = newCourse();
  sem.courses.push(c);
  render();
  changed();
  if (focus) focusCourse(c.id);
}

function focusCourse(id: string, field = '.f-code') {
  const input = refs.rows.get(id)?.row.querySelector<HTMLInputElement>(field);
  input?.focus();
  input?.select();
}

function addYear() {
  const n = store.years.length;
  const y: Year = {
    id: uid(),
    name: `Year ${n + 1}`,
    semesters: [0, 1].map((i) => ({ id: uid(), name: semName(i), courses: [] })),
  };
  store.years.push(y);
  render();
  changed();
  const el = document.querySelector<HTMLElement>(`[data-year="${y.id}"]`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast(`${y.name} added with two semesters`);
}

function addSemester(y: Year) {
  collapsed.delete(y.id);
  persistCollapsed();
  y.semesters.push({ id: uid(), name: semName(y.semesters.length), courses: [] });
  render();
  changed();
}

// ───────────────────────── rendering ─────────────────────────

function render() {
  refs.years.clear();
  refs.sems.clear();
  refs.rows.clear();
  const root = $('#years');
  root.replaceChildren(
    ...store.years.map((y, i) => renderYear(y, i)),
    h('button', { class: 'add-year', type: 'button', onclick: addYear },
      h('span', { class: 'plus' }, icon('plus')),
      h('span', {}, h('strong', {}, `Add Year ${store.years.length + 1}`), h('small', {}, 'Comes with a First and Second Semester — add courses as you register')),
    ),
  );
  refresh();
}

function renderYear(y: Year, index: number): HTMLElement {
  const gpa = h('strong', {}, '—');
  const units = h('strong', {}, '—');
  refs.years.set(y.id, { gpa, units });

  const section = h('section', { class: `year${collapsed.has(y.id) ? ' collapsed' : ''}`, dataset: { year: y.id } });
  const toggle = () => {
    section.classList.toggle('collapsed');
    if (section.classList.contains('collapsed')) collapsed.add(y.id);
    else collapsed.delete(y.id);
    persistCollapsed();
  };

  const head = h('header', { class: 'year-head' },
    h('button', { class: 'icon-btn chev', type: 'button', title: 'Collapse / expand', 'aria-label': 'Collapse or expand year', onclick: toggle }, icon('chevron')),
    h('span', { class: 'year-index' }, String(index + 1)),
    h('input', {
      class: 'year-name',
      value: y.name,
      'aria-label': 'Year name',
      spellcheck: 'false',
      oninput: (e: Event) => {
        y.name = (e.target as HTMLInputElement).value;
        changed();
      },
    }),
    h('div', { class: 'year-stats' },
      h('div', { class: 'pill-stat' }, h('span', {}, 'Units'), units),
      h('div', { class: 'pill-stat' }, h('span', {}, 'Year GPA'), gpa),
    ),
    h('div', { class: 'year-actions' },
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', title: 'Add a semester to this year', onclick: () => addSemester(y) }, icon('plus'), 'Semester'),
      h('button', {
        class: 'icon-btn danger',
        type: 'button',
        title: 'Delete this year',
        'aria-label': `Delete ${y.name}`,
        onclick: () => withUndo(`Deleted ${y.name || 'year'}`, () => store.years.splice(store.years.indexOf(y), 1)),
      }, icon('trash')),
    ),
  );

  const semesters = h('div', { class: 'semesters' },
    ...y.semesters.map((s) => renderSemester(y, s)),
    y.semesters.length === 0 &&
      h('button', { class: 'add-sem-tile', type: 'button', onclick: () => addSemester(y) }, icon('layers'), 'Add a semester'),
  );

  section.append(head, semesters);
  return section;
}

function renderSemester(y: Year, s: Semester): HTMLElement {
  const status = h('span', { class: 'chip' }, '');
  const gpa = h('strong', {}, '—');
  const units = h('b', {}, '0');
  const points = h('b', {}, '0');
  refs.sems.set(s.id, { gpa, units, points, status });

  const body =
    s.courses.length === 0
      ? h('div', { class: 'empty-sem' }, 'No courses yet — add the ones you registered for.')
      : h('div', { class: 'table', role: 'table' },
          h('div', { class: 'row head', role: 'row' },
            h('span', {}, 'Code'), h('span', {}, 'Course title'), h('span', { style: 'text-align:center' }, 'Units'),
            h('span', {}, 'Grade'), h('span', { class: 'r' }, 'Pts'), h('span', {}),
          ),
          ...s.courses.map((c) => renderCourse(s, c)),
        );

  return h('article', { class: 'sem', dataset: { sem: s.id } },
    h('header', { class: 'sem-head' },
      h('input', {
        class: 'sem-name',
        value: s.name,
        'aria-label': 'Semester name',
        spellcheck: 'false',
        oninput: (e: Event) => {
          s.name = (e.target as HTMLInputElement).value;
          changed();
        },
      }),
      status,
      h('button', {
        class: 'icon-btn danger',
        type: 'button',
        title: 'Delete this semester',
        'aria-label': `Delete ${s.name}`,
        onclick: () => withUndo(`Deleted ${s.name || 'semester'}`, () => y.semesters.splice(y.semesters.indexOf(s), 1)),
      }, icon('trash')),
    ),
    body,
    h('button', { class: 'btn btn-ghost btn-sm add-course', type: 'button', onclick: () => addCourse(s) }, icon('plus'), 'Add course'),
    h('footer', { class: 'sem-foot' },
      h('span', {}, units, ' units'),
      h('span', {}, points, ' points'),
      h('span', { class: 'sem-gpa' }, h('span', {}, 'GPA'), gpa),
    ),
  );
}

function renderCourse(s: Semester, c: Course): HTMLElement {
  const pts = h('span', { class: 'pts' }, '—');

  const onEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const i = s.courses.indexOf(c);
    const next = s.courses[i + 1];
    if (next) focusCourse(next.id);
    else addCourse(s);
  };

  const grade = h('select', {
    class: 'grade',
    'aria-label': `Grade for ${c.code || 'course'}`,
    title: 'Leave as — until the result is out',
    onchange: (e: Event) => {
      const v = (e.target as HTMLSelectElement).value;
      c.grade = isGrade(v) ? v : null;
      changed();
    },
  },
    h('option', { value: '' }, '—'),
    ...GRADES.map((g) => h('option', { value: g }, `${g}  ·  ${GRADE_POINTS[g]}`)),
  );
  grade.value = c.grade ?? '';

  const row = h('div', { class: 'row course', role: 'row', dataset: { grade: c.grade ?? 'none' } },
    h('input', {
      class: 'field f-code',
      value: c.code,
      placeholder: 'CODE',
      'aria-label': 'Course code',
      spellcheck: 'false',
      autocomplete: 'off',
      oninput: (e: Event) => {
        c.code = (e.target as HTMLInputElement).value.toUpperCase();
        changed();
      },
      onkeydown: onEnter,
    }),
    h('input', {
      class: 'field f-title',
      value: c.title,
      placeholder: 'Course title',
      title: c.title || '',
      'aria-label': 'Course title',
      autocomplete: 'off',
      oninput: (e: Event) => {
        const input = e.target as HTMLInputElement;
        c.title = input.value;
        input.title = input.value;
        changed();
      },
      onkeydown: onEnter,
    }),
    h('input', {
      type: 'number',
      class: 'field f-units',
      value: String(c.units),
      min: 0,
      max: MAX_UNITS_PER_COURSE,
      step: 1,
      inputmode: 'numeric',
      'aria-label': 'Units',
      oninput: (e: Event) => {
        const n = Math.round(Number((e.target as HTMLInputElement).value));
        c.units = Number.isFinite(n) ? Math.min(MAX_UNITS_PER_COURSE, Math.max(0, n)) : 0;
        changed();
      },
      onblur: (e: Event) => ((e.target as HTMLInputElement).value = String(c.units)),
      onkeydown: onEnter,
    }),
    h('span', { class: 'grade-wrap' }, grade, icon('chevron')),
    pts,
    h('button', {
      class: 'icon-btn danger',
      type: 'button',
      title: 'Delete course',
      'aria-label': `Delete ${c.code || 'course'}`,
      onclick: () => withUndo(`Deleted ${c.code || 'course'}`, () => s.courses.splice(s.courses.indexOf(c), 1)),
    }, icon('x')),
  );
  refs.rows.set(c.id, { row, pts });
  return row;
}

// ───────────────────────── live numbers ─────────────────────────

function refresh() {
  for (const y of store.years) {
    const yt = totals(semesterCourses(y));
    const yr = refs.years.get(y.id);
    if (yr) {
      yr.gpa.textContent = yt.gradedUnits ? fmtGpa(yt.gpa) : '—';
      yr.units.textContent = yt.pendingUnits ? `${yt.gradedUnits} / ${yt.registeredUnits}` : String(yt.registeredUnits);
    }
    for (const s of y.semesters) {
      const t = totals(s.courses);
      const r = refs.sems.get(s.id);
      if (r) {
        r.gpa.textContent = t.gradedUnits ? fmtGpa(t.gpa) : '—';
        r.gpa.classList.toggle('first', t.gradedUnits > 0 && trunc2(t.gpa) >= FIRST_CLASS_MIN);
        r.units.textContent = t.pendingUnits ? `${t.gradedUnits}/${t.registeredUnits}` : String(t.registeredUnits);
        r.points.textContent = String(t.points);
        const [key, label] =
          t.courseCount === 0 ? ['empty', 'Empty']
          : t.pendingUnits === 0 ? ['done', 'Completed']
          : t.gradedUnits === 0 ? ['awaiting', 'Awaiting results']
          : ['progress', `${t.gradedCount}/${t.courseCount} graded`];
        r.status.dataset.status = key;
        r.status.textContent = label;
      }
      for (const c of s.courses) {
        const rr = refs.rows.get(c.id);
        if (!rr) continue;
        rr.row.dataset.grade = c.grade ?? 'none';
        rr.pts.textContent = c.grade ? String(c.units * GRADE_POINTS[c.grade]) : '—';
        rr.pts.classList.toggle('none', !c.grade);
      }
    }
  }
  refreshHero();
}

function refreshHero() {
  const t = totals(allCourses(store));
  const target = store.profile.targetUnits;
  const o = firstClassOutlook(t, target);
  const has = t.gradedUnits > 0;
  const cls = classify(t.gpa);
  const cgpa = has ? fmtGpa(t.gpa) : '0.00';

  bindAll('cgpa', cgpa);
  bindAll('class', has ? cls.name : 'No results yet');
  bindAll('class-short', has ? cls.short : '—');
  bindAll('units', `${t.gradedUnits}/${target}`);
  bindAll('units-done', String(t.gradedUnits));
  bindAll('target', String(target));
  bindAll('points', String(t.points));
  bindAll('pending', String(t.pendingUnits));
  bindAll('best', fmtGpa(o.bestPossible));

  $('#class-badge').dataset.class = has ? cls.key : '';
  document.querySelectorAll<HTMLElement>('.mini-badge').forEach((el) => (el.dataset.class = has ? cls.key : ''));
  $('#meter-pin').style.setProperty('--pos', String(Math.min(1, trunc2(t.gpa) / 5)));

  const circumference = 2 * Math.PI * 52;
  const pct = Math.min(1, t.gradedUnits / Math.max(1, target));
  $<SVGCircleElement>('#ring-fg').style.strokeDashoffset = String(circumference * (1 - pct));

  const targetInput = $<HTMLInputElement>('#target-units');
  if (document.activeElement !== targetInput) targetInput.value = String(target);

  const req = o.requiredAvg === null ? '' : Math.max(0, o.requiredAvg).toFixed(2);
  const left = plural(o.remainingUnits, 'unit');
  const gap = Math.abs(o.cushion).toFixed(2);
  let title: string;
  let body: string;
  let short: string;
  switch (o.status) {
    case 'no-data':
      title = 'Add your first grades';
      body = `A <b>4.50</b> average across all <b>${target}</b> units gets you a First Class.`;
      short = 'No grades yet';
      break;
    case 'secured':
      title = 'First Class <em>locked in</em>';
      body = `Even the lowest grades in your remaining <b>${left}</b> keep you at <b>4.50+</b>. Outstanding.`;
      short = 'First Class secured';
      break;
    case 'on-track':
      title = `Average <em>${req}</em> or better`;
      body = `across your remaining <b>${left}</b> keeps you in First Class. You're <b>${gap}</b> above the 4.50 line.`;
      short = `Need ${req} avg in last ${o.remainingUnits}u`;
      break;
    case 'reachable':
      title = `Need a <em>${req}</em> average`;
      body = `across your remaining <b>${left}</b> to finish on First Class. You're <b>${gap}</b> below 4.50 right now.`;
      short = `Need ${req} avg in last ${o.remainingUnits}u`;
      break;
    case 'out-of-reach':
      title = 'First Class out of reach';
      body = `Straight A's in the remaining <b>${left}</b> would end at <b>${fmtGpa(o.bestPossible)}</b>. Aim for the strongest ${classify(o.bestPossible).name}.`;
      short = `Best possible ${fmtGpa(o.bestPossible)}`;
      break;
    case 'final':
      title = `Final: <em>${cls.name}</em>`;
      body = `All <b>${target}</b> units are graded. Final CGPA <b>${cgpa}</b>.`;
      short = 'All units graded';
      break;
  }
  $('#outlook-title').innerHTML = title;
  $('#outlook-body').innerHTML = body;
  bindAll('outlook-short', short);

  drawChart(timeline(store));
}

// ───────────────────────── chart ─────────────────────────

function drawChart(points: TimelinePoint[]) {
  const svg = $<SVGSVGElement>('#chart');
  const W = 360, H = 160;
  const pad = { l: 26, r: 8, t: 16, b: 24 };
  if (!points.length) {
    svg.innerHTML = `<text class="empty" x="${W / 2}" y="${H / 2}" text-anchor="middle">Your trend appears once a semester has grades</text>`;
    return;
  }
  const lo = Math.max(0, Math.min(3, Math.floor(Math.min(...points.map((p) => Math.min(p.gpa, p.cgpa))) * 2) / 2));
  const hi = 5;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / points.length;
  const x = (i: number) => pad.l + slot * (i + 0.5);
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo)) * ih;
  const barW = Math.min(34, slot * 0.46);

  let out = `<defs>
    <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7383ff" stop-opacity=".85"/><stop offset="1" stop-color="#7383ff" stop-opacity=".12"/></linearGradient>
    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  </defs>`;
  for (let v = lo; v <= hi + 1e-9; v += 0.5) {
    out += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    out += `<text x="${pad.l - 6}" y="${y(v) + 3}" text-anchor="end">${v.toFixed(1)}</text>`;
  }
  out += `<line class="fc-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(FIRST_CLASS_MIN)}" y2="${y(FIRST_CLASS_MIN)}"/>`;

  points.forEach((p, i) => {
    const top = y(p.gpa);
    out += `<g><title>${esc(p.title)} — GPA ${fmtGpa(p.gpa)}, CGPA ${fmtGpa(p.cgpa)} (${p.units} units)</title>`;
    out += `<rect class="bar" x="${x(i) - barW / 2}" y="${top}" width="${barW}" height="${Math.max(0, pad.t + ih - top)}" rx="5"/>`;
    out += `<text class="bar-val" x="${x(i)}" y="${pad.t + ih - 7}" text-anchor="middle">${fmtGpa(p.gpa)}</text></g>`;
    out += `<text class="x-label" x="${x(i)}" y="${H - 6}" text-anchor="middle">${p.label}</text>`;
  });

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.cgpa)}`).join(' ');
  if (points.length > 1) {
    out += `<path class="cgpa-area" d="${line} L${x(points.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z"/>`;
    out += `<path class="cgpa-path" d="${line}"/>`;
  }
  points.forEach((p, i) => (out += `<circle class="cgpa-dot" cx="${x(i)}" cy="${y(p.cgpa)}" r="3.5"><title>CGPA ${fmtGpa(p.cgpa)}</title></circle>`));
  out += `<text class="fc-label" x="${W - pad.r}" y="${y(FIRST_CLASS_MIN) - 4}" text-anchor="end">4.50</text>`;
  svg.innerHTML = out;
}

// ───────────────────────── boot ─────────────────────────

function wireStaticControls() {
  const addTop = $('#add-year-top');
  addTop.append(icon('plus'), 'Add year');
  addTop.addEventListener('click', addYear);

  $<HTMLInputElement>('#target-units').addEventListener('input', (e) => {
    const n = Math.round(Number((e.target as HTMLInputElement).value));
    if (!Number.isFinite(n) || n < 1) return;
    store.profile.targetUnits = Math.min(1000, n);
    changed();
  });

  // Mini banner appears once the hero is scrolled away.
  const mini = $('#minibar');
  new IntersectionObserver(([entry]) => mini.classList.toggle('show', !entry.isIntersecting), {
    rootMargin: '-120px 0px 0px 0px',
  }).observe($('#hero'));

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      dirty = true;
      void flush();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (dirty) void flush(true);
  });
}

async function init() {
  wireStaticControls();
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    const body = (await res.json()) as Store & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    store = body;
    render();
    setSave('saved', store.updatedAt);
  } catch (e) {
    setSave('error', 'could not load');
    $('#years').replaceChildren(
      h('div', { class: 'error-panel' },
        h('h3', {}, 'Could not load your results'),
        h('p', {}, e instanceof TypeError ? 'The server is not running. Start it with start.bat (or npm start) and refresh.' : (e as Error).message),
      ),
    );
  }
}

void init();
