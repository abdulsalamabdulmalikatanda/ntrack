# NTrack

NTrack is an institutional academic and attendance management application.

## Current application

The active frontend is a React 19 + TypeScript + Vite application.

- `index.html` is the single web entry point.
- `main.tsx` mounts the React application.
- `App.tsx` contains the current interface preview.
- `index.css` contains the design system and responsive styles.
- `sw.js` provides a limited static-asset/offline shell cache.

Legacy standalone HTML dashboards and their separate Supabase client have been removed from the active repair branch. The Git history retains the prior files.

## Development scripts

- `pnpm dev` — start the Vite development server.
- `pnpm typecheck` — run the TypeScript compiler without emitting files.
- `pnpm build` — create a production build.
- `pnpm check` — run type checking and the production build.
- `pnpm preview` — preview a production build locally.

## Important status

The current application is a frontend demonstration. Login, student registration, password recovery, QR scanning, attendance writes, reports, notifications, awards, and offline attendance synchronization are not connected to a live backend.

The "Open sample workspace" option is for interface review only. It is not authentication and must never be used as a production access mechanism.

Supabase has intentionally not been connected as part of this frontend cleanup. Before integration, the product's role model, academic structure, authentication lifecycle, attendance rules, and row-level security policies must be implemented and tested together.

## Product roles

- Super Admin
- Admin
- Instructor
- Student

Roles are intended to be resolved from the authenticated and authorised account, never selected by the user on the production login screen.
