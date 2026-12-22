// Loaded before the server. Next keeps whatever X-Forwarded-For a visitor sends, so a visitor could
// invent a new address for every request and never meet the sign-in limits. Unless a proxy we trust
// sits in front (TRUST_PROXY=true), replace it with the address the connection really came from.
import http from 'node:http';

if (process.env.TRUST_PROXY !== 'true') {
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, ...args) {
    if (event === 'request') args[0].headers['x-forwarded-for'] = args[0].socket.remoteAddress ?? 'unknown';
    return emit.call(this, event, ...args);
  };
}
