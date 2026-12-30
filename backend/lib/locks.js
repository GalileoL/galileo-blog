// Locks live in this process, like the semaphores and the quota: a crash
// releases them, and nobody can remove a lock that someone else holds
const held = new Set();

export const isLocked = (key) => held.has(key);

// run fn while holding the lock, or fail with 409 if it is taken
export const withLock = async (key, fn) => {
  if (held.has(key)) {
    throw Object.assign(new Error("locked"), { status: 409 });
  }
  held.add(key);
  try {
    return await fn();
  } finally {
    held.delete(key);
  }
};
