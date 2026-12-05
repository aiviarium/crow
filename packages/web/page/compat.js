// A connection that fails because the hub and Crow are of versions that do not go together, in Sparrow's own words
// (compat): a hub on another Sparrow protocol (GoAway unsupported_version at Hello), or one that needs a newer host API
// than the page gives web modules (426 at /connect). Each message says what to do: update Crow or upgrade the hub.
import { compat } from '@aiviarium/sparrow';

const versions = (s) => s.trim().split(/\s+/).filter(Boolean).map(Number).filter(Number.isInteger);

/**
 * The message for a version failure, or undefined for any other error. `self` is Crow's name and version, and
 * `hostApi` the host API the page gives web modules.
 */
export function versionMessage(e, self, hostApi) {
  if (!e) return undefined;
  if (e.code === 'unsupported_version') {
    // The session adds both sides' versions to the hub's reason (Session.onGoAway).
    const m = /the server speaks \[([^\]]*)\], this client \[([^\]]*)\]/.exec(e.rawMessage || e.message || '');
    if (m) return compat.protocolMessage(self, versions(m[1]), versions(m[2]));
  }
  if (e.status === 426 && typeof e.body === 'string') {
    // "hostApi 3.3.0 is too old for this host (needs 3.4.0)", from the hub's web edge.
    const m = /\(needs ([^)\s]+)\)/.exec(e.body);
    if (m) return compat.hostApiMessage(self, m[1], hostApi);
  }
  return undefined;
}
