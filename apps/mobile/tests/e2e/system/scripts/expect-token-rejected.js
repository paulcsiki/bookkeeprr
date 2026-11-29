/* global http, SERVER_URL, TOKEN */
// Maestro runScript (GraalJS): after "Sign out everywhere" the other phone's
// Bearer token must be dead (401 from GET /api/mobile/me).
var me = http.get(SERVER_URL + '/api/mobile/me', {
  headers: { Authorization: 'Bearer ' + TOKEN },
});
if (me.status !== 401) {
  throw new Error('expected the old token to be rejected with 401, got ' + me.status);
}
