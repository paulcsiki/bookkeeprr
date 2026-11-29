/* global http, json, output, EXPECT, FOLD_CTL */
// Asserts what the BookkeeprrFoldState native module last reported (read from
// logcat by scripts/mobile-e2e/fold-ctl.py /native). EXPECT is a substring of
// the module's log line, e.g. 'state=HALF_OPENED' or 'feature none'.
var base = typeof FOLD_CTL !== 'undefined' ? FOLD_CTL : 'http://127.0.0.1:8781';
var res = http.get(base + '/native?expect=' + encodeURIComponent(EXPECT));
if (!res.ok) throw new Error('fold-ctl: /native answered ' + res.status);
var last = json(res.body).native;
output.native = last;
if (last.indexOf(EXPECT) < 0) throw new Error('native fold state "' + last + '" does not contain "' + EXPECT + '"');
