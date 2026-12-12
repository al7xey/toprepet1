// Server-side release steps must use explicit local inputs, not a live site.
globalThis.fetch = async () => {
  // Throwing alone is insufficient: optional fetches can swallow the rejection.
  process.exitCode = 1;
  throw new Error('Network fetch is forbidden during a release build');
};
