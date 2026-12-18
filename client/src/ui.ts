// In-game UI only (owner, 2026-12-12: "dont allow right clicks and only in game UI, no pop UI from browser"): our own
// confirm dialog instead of window.confirm/alert/prompt, no browser context menu, no text selection or drag ghosts
// outside text fields, no page zoom (the map zooms itself), and a fullscreen toggle for the menu.

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} is missing`);
  return e as T;
}

// Asks in the game's own dialog; resolves true for the confirm button, false for cancel, Escape or a click outside.
// The same dialog with a text field: the text typed (trimmed), or null when cancelled.
export async function askText(title: string, text: string, confirmLabel: string, value = "", maxLength = 32): Promise<string | null> {
  const input = el<HTMLInputElement>("ask-input");
  input.hidden = false;
  input.value = value;
  input.maxLength = maxLength;
  const enter = (e: KeyboardEvent): void => {
    if (e.key === "Enter") {
      e.preventDefault();
      el<HTMLButtonElement>("ask-ok").click();
    }
  };
  input.addEventListener("keydown", enter);
  const shown = ask(title, text, confirmLabel);
  input.focus();
  input.select();
  const ok = await shown;
  input.removeEventListener("keydown", enter);
  input.hidden = true;
  return ok ? input.value.trim() : null;
}

export function ask(title: string, text: string, confirmLabel: string, danger = false): Promise<boolean> {
  const dlg = el<HTMLDialogElement>("ask");
  el("ask-title").textContent = title;
  el("ask-text").textContent = text;
  const ok = el<HTMLButtonElement>("ask-ok");
  ok.textContent = confirmLabel;
  ok.className = danger ? "danger" : "gold";
  return new Promise((resolve) => {
    const done = (v: boolean): void => {
      ok.removeEventListener("click", yes);
      el("ask-cancel").removeEventListener("click", no);
      dlg.removeEventListener("close", closed);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const yes = (): void => done(true);
    const no = (): void => done(false);
    // (a dialog closed by Escape is no longer open when its close event comes; the close event of the question just
    // answered can arrive after the next question opened: that one is still open, and is not cancelled by it)
    const closed = (): void => { if (!dlg.open) done(false); };
    ok.addEventListener("click", yes);
    el("ask-cancel").addEventListener("click", no);
    dlg.addEventListener("close", closed);
    dlg.showModal();
    if (el("ask-input").hidden) ok.focus();
  });
}

const editable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select") !== null);

// Turns off the browser's own menus, selection, dragging and page zoom.
export function lockBrowserUi(): void {
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("dragstart", (e) => e.preventDefault());
  document.addEventListener("selectstart", (e) => {
    if (!editable(e.target)) e.preventDefault();
  });
  // Safari's pinch zoom of the page (gesture events) and Ctrl/⌘ + wheel or +/- zoom of the page on desktop
  for (const name of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(name, (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);
  }
  window.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "0"].includes(e.key)) e.preventDefault();
  });
  // double-tap zoom: `touch-action: manipulation` in style.css; pinch: the viewport meta and the map's own touch-action
}

export function fullscreenSupported(): boolean {
  return typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled;
}

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
}
