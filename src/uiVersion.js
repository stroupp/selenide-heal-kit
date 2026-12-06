// ?ui=v2 simulates a later release in which developers renamed some test ids.
const version = new URLSearchParams(location.search).get('ui') ?? 'v1';

export function tid(v1, v2) {
  return version === 'v2' ? v2 : v1;
}
