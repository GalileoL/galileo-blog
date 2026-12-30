const bytesFromEnv = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};

const GB = 1024 * 1024 * 1024;

export const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024; // 5MB
export const GLOBAL_MAX_CONCURRENCY = 16; // global max concurrency
export const USER_MAX_CONCURRENCY = 4; // single user max concurrency
export const MAX_UPLOAD_SIZE = bytesFromEnv("MAX_UPLOAD_SIZE", 2 * GB); // single file
export const USER_QUOTA_BYTES = bytesFromEnv("USER_QUOTA_BYTES", 5 * GB); // user total (tmp+files)
export const MAX_OPEN_UPLOADS = 20; // unfinished uploads per user
export const TMP_EXPIRE_MS = 24 * 60 * 60 * 1000; // tmp 24h expire
