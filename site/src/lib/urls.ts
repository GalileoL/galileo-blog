/** Resolve an app-local path against the mount point configured in Astro. */
export function sitePath(path: `/${string}`): string {
  return `${import.meta.env.BASE_URL}${path.slice(1)}`;
}
