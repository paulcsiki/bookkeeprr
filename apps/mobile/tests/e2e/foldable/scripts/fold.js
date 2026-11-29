/* global http, json, output, POSTURE, FOLD_CTL */
// Maestro runScript helper for the foldable posture control
// (scripts/mobile-e2e/fold-ctl.py at the repo root, started by the harness
// with --foldable). Runs on the host, not on the device. Env:
//   POSTURE   'fold' (cover screen), 'unfold' (inner screen, flat) or
//             'half' (inner screen half-opened, book posture) or 'state'
//   FOLD_CTL  the helper's base URL from the host (default http://127.0.0.1:8781)
var base = typeof FOLD_CTL !== 'undefined' ? FOLD_CTL : 'http://127.0.0.1:8781';
var res = http.get(base + '/' + POSTURE);
if (!res.ok) throw new Error('fold-ctl: ' + POSTURE + ' answered ' + res.status);
output.fold = json(res.body);
