let _getToken = null;
let inflight = null; // { promise, at, skipCache }

export function setAuthTokenProvider(fn) {
  _getToken = typeof fn === "function" ? fn : null;
  inflight = null;
}

export function clearAuthTokenProvider() {
  setAuthTokenProvider(null);
}

/**
 * Get the authentication token
 * @param {object} opt
 * @param {boolean} opt.force - Force a refresh of the token
 * @param {boolean} opt.skipCache - Skip the cache and fetch a new token
 * @returns {Promise<string|null>}
 */
export async function getAuthToken(opt = {}) {
  const skipCache = Boolean(opt.force || opt.skipCache);
  if (!_getToken) return null;

  // share calls made close together, but a forced call needs a forced result
  const now = Date.now();
  if (
    inflight &&
    now - inflight.at < 200 &&
    (inflight.skipCache || !skipCache)
  ) {
    return inflight.promise;
  }

  const getToken = _getToken;
  const promise = Promise.resolve()
    .then(() => getToken({ skipCache }))
    .then((token) => token ?? null);
  const entry = { promise, at: now, skipCache };
  inflight = entry;

  try {
    return await promise;
  } finally {
    if (inflight === entry) inflight = null;
  }
}
