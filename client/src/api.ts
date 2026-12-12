// OpenWar API client: JSON over fetch, typed with the messages generated from the OkayScript server
// (generated/messages.ts). The session token is kept in localStorage.
import type { ErrorReply } from "./generated/messages.js";

const KEY = "openwar.token";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let token = readToken();

// Where the game API is: "" (the same site, the native server) or a full URL such as
// https://<project>.supabase.co/functions/v1/openwar (the page on GitHub Pages, the API on Supabase), from config.json.
let base = "";
export function setBase(url: string): void {
  base = url.replace(/\/+$/, "");
}
export function apiUrl(path: string): string {
  return base + path;
}

function readToken(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function getToken(): string {
  return token;
}

export function signedIn(): boolean {
  return token !== "";
}

const tokenListeners: Array<(t: string) => void> = [];

export function onTokenChange(f: (t: string) => void): void {
  tokenListeners.push(f);
}

export function setToken(t: string): void {
  token = t;
  try {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  } catch {
    // private window: the token lives only in this page
  }
  for (const f of tokenListeners) f(t);
}

async function call<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (auth && token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? null : JSON.stringify(body) });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // not JSON
  }
  if (!res.ok) {
    if (res.status === 401 && token && path !== "/api/login") setToken("");
    const message = (data as ErrorReply | null)?.error ?? `request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export function get<T>(path: string): Promise<T> {
  return call<T>("GET", path);
}

// A GET without the session token: answers that are the same for every player (map data), so they can be cached.
export function getPublic<T>(path: string): Promise<T> {
  return call<T>("GET", path, undefined, false);
}

export function post<T>(path: string, body: unknown = {}): Promise<T> {
  return call<T>("POST", path, body);
}
