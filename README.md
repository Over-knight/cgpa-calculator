# CGPA Tracker

A personal CGPA calculator on a 5-point scale. The backend is written in TypeScript and the frontend is a single page.

## Run it

Double-click **`start.bat`**. You can also run:

```
npm install
npm start
```

This builds the TypeScript, starts the server on http://localhost:4321 and opens it in your browser.
Press `Ctrl+C` in the terminal to stop the server.

## Where your results live

`data/results.json` holds every year, semester, course and grade. Each edit on the page saves to this file
automatically. Before each save the previous version is copied to `data/results.backup.json`.

## Project layout

| Path | What it is |
| --- | --- |
| `src/server/server.ts` | HTTP server: `GET/PUT /api/data`, `GET /api/summary`, static files |
| `src/server/store.ts` | Validation + atomic read/write of `data/results.json` |
| `src/server/seed.ts` | Initial results, used only when `results.json` doesn't exist yet |
| `src/shared/gpa.ts` | Grade points, GPA/CGPA maths, degree classes, first-class outlook (shared by server + browser) |
| `src/client/app.ts` | The UI |
| `public/` | `index.html`, `styles.css`, compiled JS |

Grades: A=5, B=4, C=3, D=2, E=1, F=0. Degree classes: First ≥ 4.50, 2:1 ≥ 3.50, 2:2 ≥ 2.40, Third ≥ 1.50.
The page truncates GPAs to 2 d.p. and never rounds up, so a 4.499 displays as 4.49, not 4.50.
