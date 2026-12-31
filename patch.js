const fs = require('fs');
const file = 'www/index.html';
let html = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const FINAL_URL = 'https://script.google.com/macros/s/AKfycbz_ZaHs7uedM3kA1Tg5LhkklyLTwS_bxmY0V19rfrX1yVgrKRhGVKRq8H8Edhb_Vg8m/exec';

// 1. Insert your final Apps Script URL
html = html.replace(
  /var\s+GOOGLE_SCRIPT_URL\s*=\s*['"][^'"]*['"]\s*;/,
  `var GOOGLE_SCRIPT_URL = '${FINAL_URL}';`
);

// 2. Fix POST requests so Android receives JSON responses
html = html.replace(
  /return\s+fetch\(\s*GOOGLE_SCRIPT_URL\s*,\s*\{\s*method:\s*['"]POST['"]\s*,\s*mode:\s*['"]no-cors['"][\s\S]*?body:\s*JSON\.stringify\(payload\)\s*\}\s*\);/,
  `return fetch(GOOGLE_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  }).then(function (res) {
    return res.json();
  });`
);

// 3. Ensure callBackend exists
if (!/function\s+callBackend\s*\(/.test(html)) {
  html = html.replace(
    /function\s+sendPayload\s*\(payload\)/,
    'function callBackend(payload) { return sendPayload(payload); }\nfunction sendPayload(payload)'
  );
}

// 4. Batch table rows with DocumentFragment (removes table rendering lag)
if (html.includes("tbody.innerHTML = '';\n  var nextState = {};")) {
  html = html
    .replace(
      "tbody.innerHTML = '';\n  var nextState = {};",
      "var frag = document.createDocumentFragment();\n  var nextState = {};"
    )
    .replace(
      /tbody\.appendChild\(tr\);\s*\n\s*\}\);/,
      "frag.appendChild(tr);\n  });\n  tbody.innerHTML = '';\n  tbody.appendChild(frag);"
    );
}

// 5. Instant localStorage startup cache + skip unnecessary 60s redraws
if (!html.includes('__lastSheetDataHash')) {
  html = html.replace(
    /function\s+fetchVehiclesFromSheet\s*\(\)\s*\{[\s\S]*?\.catch\(function\s*\(\)\s*\{\}\);\s*\}/,
    `var __lastSheetDataHash = '';
function applyInitialDataPayload(data, skipCacheSave) {
  if (!data || !data.ok) return;
  var hash = JSON.stringify({ s: data.sheets, v: data.vehicles, e: data.entries, d: data.defaults, m: data.mailConfig, g: data.vehicleGpsUrls });
  if (hash === __lastSheetDataHash) return;
  __lastSheetDataHash = hash;
  if (!skipCacheSave) {
    try { localStorage.setItem('bike_cached_initial_v1', JSON.stringify(data)); } catch (e) {}
  }
  applyVehiclesFromSheet(data.vehicles, data.sheets);
  applyEntriesFromSheet(data.entries, data.defaults, data.headersBySheet);
  if (data.mailConfig) applyMailConfig(data.mailConfig);
  if (data.vehicleGpsUrls && typeof applyVehicleGpsUrlsFromSheet === 'function') applyVehicleGpsUrlsFromSheet(data.vehicleGpsUrls);
}
function fetchVehiclesFromSheet() {
  if (!navigator.onLine || !hasSheetBackend()) return Promise.resolve();
  if (isAppsScriptHost()) {
    return new Promise(function (resolve) {
      google.script.run
        .withSuccessHandler(function (data) { applyInitialDataPayload(data, false); resolve(); })
        .withFailureHandler(function () { resolve(); })
        .getInitialData();
    });
  }
  return fetch(GOOGLE_SCRIPT_URL + '?api=1&t=' + Date.now(), { method: 'GET', cache: 'no-store' })
    .then(function (res) { return res.json(); })
    .then(function (data) { applyInitialDataPayload(data, false); })
    .catch(function () {});
}`
  );
  html = html.replace(
    /(\n\s*fetchVehiclesFromSheet\(\);)/,
    `\n  try { var _c = JSON.parse(localStorage.getItem('bike_cached_initial_v1') || 'null'); if (_c && _c.ok) applyInitialDataPayload(_c, true); } catch (e) {}$1`
  );
}

// 6. Remove backdrop-blur (causes scroll lag on Android) & clean stray ending
html = html.replace(/\bbackdrop-blur(?:-[a-z0-9]+)?\b/g, '');
html = html.replace(/&#34;px-4 py-2[^<]*<\/body>/i, '</body>');

fs.writeFileSync(file, html, 'utf8');
console.log('Patched successfully!');
