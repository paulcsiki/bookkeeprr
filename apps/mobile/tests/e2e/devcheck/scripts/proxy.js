/* global http, json, output, DC, DC_KEY, DC_PROXY */
// Maestro runScript helper for the device-check proxy
// (scripts/mobile-e2e/devcheck-proxy.py at the repo root). Runs on the host,
// not on the device. Env:
//   DC      the control request after /__dc/, e.g. 'set?mode=down'
//   DC_KEY  where to store the JSON answer in `output` (default 'dc')
//   DC_PROXY  the proxy's base URL from the host (default
//             http://127.0.0.1:13121)
var base = typeof DC_PROXY !== 'undefined' ? DC_PROXY : 'http://127.0.0.1:13121';
var key = typeof DC_KEY !== 'undefined' ? DC_KEY : 'dc';
var res = http.get(base + '/__dc/' + DC);
if (!res.ok) throw new Error('devcheck proxy: ' + DC + ' answered ' + res.status);
output[key] = json(res.body);
