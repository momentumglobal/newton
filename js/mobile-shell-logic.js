// js/mobile-shell-logic.js - N-592 (MOB-2): pure rules for the Director Mobile shell.
// Declarations only: no DOM, no Graph, no registerActions. The DOM side (rail, bottom nav,
// panes, back stack) lives in mobile-app.js. Loads on mobile.html only, straight before it.

// Width (CSS px) at which the shell switches from one column + bottom nav (cover screen)
// to rail + list pane + detail pane (unfolded). The single source of truth: CSS never repeats
// it, the layout is driven by a class that mobile-app.js sets from mobileLayoutFor().
const MOBILE_TWO_PANE_MIN_PX = 700;

// The five Director Mobile tabs, in nav order. `render` / `refresh` are function NAMES,
// resolved with typeof window[name] at call time: each screen task (`task`) loads after the
// shell and only has to define its functions. render(container) paints the list screen;
// refresh(container) clears the read cache and repaints it (pull-to-refresh).
// `icon` is Lucide inline-SVG markup (stroke and fill come from CSS).
const MOBILE_SCREENS = [
  { key: 'today',   label: 'Today',   task: 'N-593', render: 'mobileRenderToday',   refresh: 'mobileRefreshToday',
    icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>' },
  { key: 'risk',    label: 'Risk',    task: 'N-594', render: 'mobileRenderRisk',    refresh: 'mobileRefreshRisk',
    icon: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>' },
  { key: 'team',    label: 'Team',    task: 'N-595', render: 'mobileRenderTeam',    refresh: 'mobileRefreshTeam',
    icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>' },
  { key: 'prep',    label: 'Prep',    task: 'N-596', render: 'mobileRenderPrep',    refresh: 'mobileRefreshPrep',
    icon: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>' },
  { key: 'actions', label: 'Actions', task: 'N-597', render: 'mobileRenderActions', refresh: 'mobileRefreshActions',
    icon: '<path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/>' },
];

// 'two-pane' at or above the breakpoint, else 'single'.
function mobileLayoutFor(width) {
  return width >= MOBILE_TWO_PANE_MIN_PX ? 'two-pane' : 'single';
}

// The registry row for a tab key, or null.
function mobileScreenFor(key) {
  return MOBILE_SCREENS.find(function (s) { return s.key === key; }) || null;
}

// Drill-down stack helpers. Both return a new array and never touch the one passed in.
function mobileDetailPush(stack, entry) { return stack.concat([entry]); }
function mobileDetailPop(stack)         { return stack.slice(0, -1); }

// Placeholder text for a tab whose screen task has not shipped yet.
function mobileComingSoonText(screen) {
  return screen.label + ' is built in ' + screen.task + '. Use Newton on desktop for now.';
}
