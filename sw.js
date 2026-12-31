// Keeps a full copy of the app on the device so it opens with no signal.
// Change VERSION with every release, and list every file the app loads.
const VERSION = 'av-survey-22';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'vendor/jspdf.umd.min.js',
  'src/ui/app.js', 'src/ui/save-file.js', 'src/ui/site-items.js', 'src/ui/photos.js', 'src/ui/photo-store.js', 'src/files/zip.js', 'src/files/bundle.js', 'src/sample/sample-room.js',
  'src/import/index.js', 'src/import/roomtrace.js', 'src/import/jpeg.js', 'src/import/apple-captured-room.js', 'src/import/usdz.js',
  'src/model/units.js', 'src/model/dimension.js', 'src/model/geometry.js', 'src/model/survey.js', 'src/model/resolve.js', 'src/model/snap.js', 'src/model/arrange.js', 'src/model/kinds.js', 'src/model/mounts.js', 'src/model/people.js', 'src/model/furniture.js', 'src/model/zones.js', 'src/model/ceiling.js', 'src/model/list.js', 'src/model/pin-kinds.js', 'src/model/pins.js', 'src/model/photos.js',
  'src/model/calcs.js', 'src/model/calc-inputs.js',
  'src/calculators/units.js', 'src/calculators/display.js', 'src/calculators/speakers.js', 'src/calculators/microphones.js', 'src/calculators/camera.js', 'src/calculators/screens.js', 'src/calculators/shots.js', 'src/calculators/together.js', 'src/calculators/area.js', 'src/calculators/survey-calcs.js', 'src/calculators/calc-text.js', 'src/ui/calcs.js', 'src/ui/workspace.js', 'src/ui/plan-panel.js', 'src/ui/shot-preview.js',
  'src/drawing/coverage.js', 'src/drawing/mesh.js', 'src/drawing/room-view.js', 'src/drawing/sheet.js', 'src/drawing/drawings.js', 'src/drawing/render.js', 'src/report/report.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('av-survey-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))); });
