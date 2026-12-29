// Сеть для карты включается только по действию посетителя.
(() => {
    const button = document.getElementById('enableMap');
    const status = document.getElementById('mapLoadStatus');
    function script(src) {
        return new Promise((resolve, reject) => {
            const el = document.createElement('script');
            el.src = src;
            el.onload = resolve;
            el.onerror = () => { el.remove(); reject(new Error('Ошибка загрузки')); };
            document.head.append(el);
        });
    }
    button?.addEventListener('click', async () => {
        button.disabled = true;
        status.textContent = 'Загрузка онлайн-карты…';
        try {
            if (!window.maplibregl) {
                const css = document.createElement('link');
                css.rel = 'stylesheet';
                css.href = 'https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.css';
                document.head.append(css);
                await script('https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.js');
            }
            await script('js/map.js?v=23');
            document.getElementById('mapPrivacy').hidden = true;
        } catch {
            status.textContent = 'Карта не загрузилась. Проверьте соединение и попробуйте снова.';
            button.disabled = false;
        }
    });

    const clear = document.getElementById('clearLocalData');
    clear?.addEventListener('click', () => {
        if (!confirm('Удалить журнал, метки, избранное и настройки этого сайта в браузере?')) return;
        try {
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith('fishguide_')) keys.push(key);
            }
            keys.forEach(key => localStorage.removeItem(key));
            document.getElementById('clearStatus').textContent = 'Локальные записи удалены. Обновите страницу, чтобы увидеть изменения.';
        } catch {
            document.getElementById('clearStatus').textContent = 'Не удалось удалить записи. Проверьте настройки браузера.';
        }
    });
})();
