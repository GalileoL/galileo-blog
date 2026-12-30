import { Semaphore } from "./semaphore.js";
import { GLOBAL_MAX_CONCURRENCY, USER_MAX_CONCURRENCY } from "./config.js";

export const globalSemaphore = new Semaphore(GLOBAL_MAX_CONCURRENCY);
const userSemaphores = new Map();

export const getUserSemaphore = (userId) => {
  if (!userSemaphores.has(userId)) {
    userSemaphores.set(userId, new Semaphore(USER_MAX_CONCURRENCY));
  }
  return userSemaphores.get(userId);
};

// user first: a user waiting for their own slots must not hold a global one
export const runLimited = (userId, fn) =>
  getUserSemaphore(userId).run(() => globalSemaphore.run(fn));

// checking the quota and reserving space must not interleave
const quotaSemaphores = new Map();
export const runQuotaCheck = (userId, fn) => {
  if (!quotaSemaphores.has(userId)) {
    quotaSemaphores.set(userId, new Semaphore(1));
  }
  return quotaSemaphores.get(userId).run(fn);
};
