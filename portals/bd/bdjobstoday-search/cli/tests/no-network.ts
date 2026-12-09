// Imported by every test file that exercises the parser or command code
// in-process, and preloaded by the CLI subprocess helper. Either way, a test
// that reaches for the network fails instead of hitting the live board.
//
// Not a bunfig.toml preload: the portal review bar forbids config files beside
// a manifest, so the guard travels with the tests that need it.
globalThis.fetch = (() => {
  throw new Error("network access is blocked in tests");
}) as unknown as typeof fetch;