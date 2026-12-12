// OpenWar API client: JSON over fetch, with the session token kept in localStorage.
"use strict";

const Api = (() => {
  let token = localStorage.getItem("openwar.token") || "";

  async function call(method, path, body) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let data = null;
    try { data = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok) {
      if (res.status === 401 && token && path !== "/api/login") setToken("");
      const err = new Error((data && data.error) || ("request failed (" + res.status + ")"));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function setToken(t) {
    token = t || "";
    if (token) localStorage.setItem("openwar.token", token);
    else localStorage.removeItem("openwar.token");
  }

  return {
    get signedIn() { return token !== ""; },
    setToken,
    get: (p) => call("GET", p),
    post: (p, b) => call("POST", p, b === undefined ? {} : b),
  };
})();
