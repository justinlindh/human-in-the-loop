// Loaded only if .releaserc.json stops listing its plugins, or lists this one.
export function verifyConditions() {
  throw new Error('This repository does not publish to npm: .releaserc.json must list its plugins without @semantic-release/npm.');
}
