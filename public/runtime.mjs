// Only the project on Pages connects to the public demonstration Sprite.
// Node reads the same setting to build the site's content security policy.
// Standalone copies and the local development server use their own host.
const hostedOrigin = 'https://pass-the-moon-caw46.sprites.app';
export function endpointFor(origin) {
  return origin === 'https://malsa-dev.github.io' ? hostedOrigin : '';
}
export const agentOrigin = typeof location === 'undefined' ? hostedOrigin : endpointFor(location.origin);
