/* global http, json, output, SERVER_URL */
// Maestro runScript (GraalJS): sign in as the e2e user through the mobile
// login route, as a second phone would, and keep that phone's Bearer token in
// output.otherPhoneToken for sign-out-everywhere-real.yaml.
var res = http.post(SERVER_URL + '/api/mobile/auth/login', {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'e2e', password: 'e2e-password-1234' }),
});
if (res.status !== 200) throw new Error('other phone sign-in failed: ' + res.status);
var token = json(res.body).token;
var me = http.get(SERVER_URL + '/api/mobile/me', {
  headers: { Authorization: 'Bearer ' + token },
});
if (me.status !== 200) throw new Error('other phone token not accepted: ' + me.status);
output.otherPhoneToken = token;
