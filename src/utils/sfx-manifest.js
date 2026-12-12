/**
 * Every sound effect bundled in `src/assets/sfx/`, keyed by file name
 * without extension (e.g. `tick-cyber`, `impact`). Vite fingerprints and
 * serves them from our own origin, which keeps the Discord CSP happy.
 *
 * Naming: `<sound>.mp3` is shared by all themes; `<sound>-<profile>.mp3`
 * overrides it for one theme's sound profile.
 */
const files = import.meta.glob('../assets/sfx/*.mp3', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const SFX_URLS = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.split('/').pop().replace(/\.mp3$/, ''), url])
);
