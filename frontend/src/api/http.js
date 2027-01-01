// This file provides a secondary encapsulation of axios
import axios from "axios";
// query string
import qs from "qs";
import { getAuthToken } from "../auth/tokenProvider.js";

const baseURL = import.meta.env.VITE_API_URL || "";
const timeout = Number(import.meta.env.VITE_API_TIMEOUT) || 5000;

export const http = axios.create({
  baseURL,
  timeout,
  // withCredentials: true,
  paramsSerializer: {
    // Use qs to stringify query parameters
    serialize: (params) =>
      qs.stringify(params, {
        arrayFormat: "brackets",
        skipNulls: true,
        sort: (a, b) => a.localeCompare(b),
      }),
  },
});

// request deduplication
const pendingRequests = new Map();
const genKey = (config) => {
  const { url, method, params, data } = config;
  return [
    method || "GET",
    url || "",
    qs.stringify(params || {}, {
      arrayFormat: "brackets",
      skipNulls: true,
      sort: (a, b) => a.localeCompare(b),
    }),
    typeof data === "string" ? data : JSON.stringify(data || {}),
  ].join("&");
};
function attachDedupe(config) {
  // keep the caller's own signal (null when there is none) across retries
  if (config._callerSignal === undefined) {
    config._callerSignal = config.signal ?? null;
  }
  const caller = config._callerSignal;
  config.signal = caller ?? undefined;
  config._dedupeKey = null;

  // only GETs are deduplicated; set config._dedupe = false to opt out
  const method = String(config.method || "get").toLowerCase();
  if (config._dedupe === false || method !== "get") return config;

  const policy = config._dedupePolicy || "last"; // "first" | "last"
  const key = genKey(config);
  const prev = pendingRequests.get(key);

  if (prev) {
    // a retry must not cancel a request that was made after the original
    if (config._isRetry) return config;
    if (policy === "first") {
      throw new axios.CanceledError("DEDUPED_FIRST_WINS");
    }
    prev.abort("DEDUPED");
  }

  const controller = new AbortController();
  if (caller?.aborted) {
    controller.abort();
  } else {
    caller?.addEventListener?.("abort", () => controller.abort(), {
      once: true,
    });
  }
  config.signal = controller.signal;
  pendingRequests.set(key, controller);
  config._dedupeKey = key;
  config._dedupeController = controller;
  return config;
}
function clearDedupe(config) {
  const key = config?._dedupeKey;
  // an aborted older request must not remove the newer request's entry
  if (key && pendingRequests.get(key) === config._dedupeController) {
    pendingRequests.delete(key);
  }
}

// Clerk user id in a session token, or null
const tokenUser = (token) => {
  try {
    const payload = token.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).sub;
  } catch {
    return null;
  }
};

// request interception, async interception, return promise
http.interceptors.request.use(async (cfg) => {
  if (cfg._withAuth === undefined) {
    cfg._withAuth = false;
  }

  cfg._retries = typeof cfg._retries === "number" ? cfg._retries : 0;
  cfg._retryDelayBase =
    typeof cfg._retryDelayBase === "number" ? cfg._retryDelayBase : 300;

  // FormData
  const isForm =
    typeof FormData !== "undefined" && cfg.data instanceof FormData;
  if (!isForm) {
    cfg.headers = cfg.headers || {};
    if (!cfg.headers["Content-Type"]) {
      cfg.headers["Content-Type"] = "application/json";
    }
  }

  // Attach auth token (_freshToken is set after a 401)
  if (cfg._withAuth === true || cfg._withAuth === "optional") {
    const token = cfg._freshToken || (await getAuthToken());
    // a retry must not run under another account than the first attempt
    const account = token ? tokenUser(token) : "signed out";
    if (cfg._isRetry && cfg._account !== account) {
      throw new Error("The signed-in account has changed");
    }
    cfg._account = account;
    if (token) {
      cfg.headers = cfg.headers || {};
      cfg.headers["Authorization"] = `Bearer ${token}`;
    }
  }

  // Attach deduplication
  return attachDedupe(cfg);
});

// response interception
http.interceptors.response.use(
  (res) => {
    clearDedupe(res.config);
    return res.data;
  },
  async (error) => {
    const cfg = error.config || {};
    clearDedupe(cfg);
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }

    const status = error.response?.status;

    // 401: retake token and retry request, force skip token cache.
    // Safe for writes too: the server rejected the request before acting.
    if (status === 401 && !cfg._retriedOnce && cfg._withAuth) {
      cfg._retriedOnce = true;
      const fresh = await getAuthToken({ force: true });
      if (fresh) {
        cfg._freshToken = fresh;
        cfg._isRetry = true;
        return http(cfg);
      }
      return Promise.reject({
        status,
        code: "UNAUTHORIZED",
        message: "Please sign in",
        raw: error,
      });
    }

    // Network Error or 5xx: retry GETs only, 2 times at most
    const isNetwork = !error.response;
    const isGet = String(cfg.method).toLowerCase() === "get";
    const retriable =
      isGet &&
      !!error.isAxiosError &&
      (isNetwork || status >= 500) &&
      (cfg._retries || 0) < 2;
    if (retriable) {
      cfg._retries = (cfg._retries || 0) + 1;
      cfg._isRetry = true;
      const delay =
        (cfg._retryDelayBase ?? 300) * Math.pow(2, cfg._retries - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
      return http(cfg);
    }
    return Promise.reject({
      status,
      code: error?.response?.data?.code || "UNIQUE_ERROR",
      message:
        error?.response?.data?.message || error.message || "Unique Error",
      raw: error,
    });
  }
);
