// Client-first local ML PWA: avoids SSR/hydration mismatch flashes with localStorage,
// camera APIs, and OPFS while keeping server API routes (/api/*) fully active.
export const ssr = false;
