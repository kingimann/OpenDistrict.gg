// Tells the player when a new version of the page is out. The page knows its own build (the commit, written into
// <meta name="openwar-build"> by the Pages workflow; "dev" when run from a checkout). version.json, next to the page,
// names the newest build; it is read on load, every five minutes and when the tab comes back into view, with a
// cache-busting query (GitHub Pages caches files for ten minutes). When it names another build, a small banner offers
// "What's new" (the changelog since this version) and "Reload". Reloading is safe: the game state is on the server.
// After an update, the first load says once what changed.

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  notes: string[];
}

interface VersionFile {
  version: string;
  sha: string;
}

const SEEN = "openwar.seenVersion";
const CHECK_MS = 5 * 60 * 1000;

// The page's own build: the map's <meta>, else the v/<commit>/ folder this code was served from (every page's code is
// there on the deployed site); "dev" in a checkout.
export function ownBuild(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="openwar-build"]')?.content;
  if (meta && meta !== "dev") return meta;
  return /\/v\/([0-9a-f]+)\//.exec(import.meta.url)?.[1] ?? meta ?? "dev";
}

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export function changelog(): Promise<ChangelogEntry[] | null> {
  return readJson<ChangelogEntry[]>("CHANGELOG.json");
}

// The changelog as HTML (entries newer than `since` when given; all otherwise). `esc` escapes text.
export function changelogHtml(entries: ChangelogEntry[], esc: (s: unknown) => string, since = ""): string {
  const list = since ? entries.slice(0, Math.max(0, entries.findIndex((e) => e.version === since))) : entries;
  const shown = list.length > 0 ? list : entries.slice(0, 1);
  return `<div class="news">${shown.map((e) => `<h3>${esc(e.title)}</h3><p class="sub">Version ${esc(e.version)} · ${esc(e.date)}</p>
    <ul>${e.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`).join("")}</div>`;
}

export class Updater {
  private latest: VersionFile | null = null;
  private current: VersionFile | null = null;

  constructor(private readonly onAvailable: (v: VersionFile) => void) {}

  get currentVersion(): string {
    return this.current?.version ?? "";
  }

  // Starts checking. `announce` is called once after the page was updated, with the version it now runs.
  async start(announce: (version: string) => void): Promise<void> {
    const v = await readJson<VersionFile>("version.json");
    // the page's own version: version.json at load time names it, when it is the same build
    if (v && v.sha === ownBuild()) {
      this.current = v;
      let seen = "";
      try {
        seen = localStorage.getItem(SEEN) ?? "";
        localStorage.setItem(SEEN, v.version);
      } catch {
        // storage blocked: no "updated" note
      }
      if (seen && seen !== v.version) announce(v.version);
    } else if (v) {
      this.found(v);
    }
    window.setInterval(() => void this.check(), CHECK_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void this.check();
    });
  }

  async check(): Promise<void> {
    const v = await readJson<VersionFile>("version.json");
    if (v) this.found(v);
  }

  private found(v: VersionFile): void {
    if (v.sha === ownBuild() || v.sha === "dev" || (this.latest && this.latest.sha === v.sha)) return;
    this.latest = v;
    this.onAvailable(v);
  }

  // Loads the newest build, past the browser's and GitHub Pages' caches.
  reload(): void {
    const sha = this.latest?.sha ?? String(Date.now());
    window.location.replace(`${window.location.pathname}?v=${encodeURIComponent(sha)}`);
  }
}

// The game's other pages (zombie mode, extraction) have no banner: they load a new build on their own. A page's own
// build is the v/<commit>/ folder its code was served from (the Pages workflow; none in a checkout); when version.json
// names another, the page reloads once to get it (a browser may keep an old page for up to ten minutes).
export async function reloadIfStale(): Promise<boolean> {
  const own = /\/v\/([0-9a-f]+)\//.exec(import.meta.url)?.[1];
  if (!own) return false;
  const latest = (await readJson<VersionFile>("version.json"))?.sha;
  const key = `openwar.reloadedFor.${latest}`;
  if (!latest || latest === own || sessionStorage.getItem(key)) return false;
  sessionStorage.setItem(key, "1");
  location.reload();
  return true;
}
