// Service worker «РЫБНЫЙ ГИД»: офлайн-доступ к справочнику.
// Версию кэша поднимать при изменении списка PRECACHE или правил кэширования.
const CACHE_NAME = 'fish-guide-v9';

const PRECACHE = [
    './index.html',
    './about.html',
    './legal.html',
    './js/privacy.js',
    './js/contact.js',
    './css/style.css',
    './js/data.js',
    './js/fish-extra.js',
    './js/fish-svg.js',
    './js/app.js',
    './js/experience.js',
    './js/bg.js',
    './js/map.js',
    './manifest.webmanifest',
    './img/icons/icon-192.png',
    './img/icons/icon-512.png',
    './img/fish/asp.webp',
    './img/fish/bream.webp',
    './img/fish/burbot.webp',
    './img/fish/carp.webp',
    './img/fish/crucian.webp',
    './img/fish/ide.webp',
    './img/fish/nelma.webp',
    './img/fish/perch.webp',
    './img/fish/pike.webp',
    './img/fish/roach.webp',
    './img/fish/rotan.webp',
    './img/fish/ruff.webp',
    './img/fish/siberian-sturgeon.webp',
    './img/fish/sterlet.webp',
    './img/fish/taimen.webp',
    './img/fish/zander.webp'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key.startsWith('fish-guide-') && key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    const sameOrigin = url.origin === self.location.origin;

    // Страницы: сеть, затем кэш этой же страницы, затем index.html (офлайн-навигация).
    // Сохраняем по собственному адресу страницы, чтобы about.html не затёр главную.
    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        const bare = url.origin + url.pathname;
                        caches.open(CACHE_NAME).then((cache) => cache.put(bare, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(req, { ignoreSearch: true })
                    .then((hit) => hit || caches.match('./index.html')))
        );
        return;
    }

    // Файлы сайта: сеть, при ошибке — кэш без учёта ?v=.
    // Свежий ответ храним без ?v=, заменяя старую копию файла.
    if (sameOrigin) {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then(async (cache) => {
                            const bare = url.origin + url.pathname;
                            const keys = await cache.keys();
                            await Promise.all(keys
                                .filter((key) => {
                                    const ku = new URL(key.url);
                                    return ku.origin === url.origin && ku.pathname === url.pathname && key.url !== bare;
                                })
                                .map((key) => cache.delete(key)));
                            await cache.put(new Request(bare), copy);
                        });
                    }
                    return res;
                })
                .catch(() => caches.match(req, { ignoreSearch: true }))
        );
        return;
    }

    // Внешние ресурсы (шрифты, карта, фото iNaturalist): сначала кэш, потом сеть.
    event.respondWith(
        caches.match(req).then((hit) => {
            if (hit) return hit;
            return fetch(req).then((res) => {
                if (res && (res.ok || res.type === 'opaque')) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return res;
            });
        })
    );
});
