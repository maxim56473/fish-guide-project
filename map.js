(function () {
    const $ = (selector) => document.querySelector(selector);

    const mapElement = $('#map');

    if (!mapElement) return;

    if (!window.maplibregl) {
        mapElement.innerHTML =
            '<p class="map-load-error">Карта не загрузилась. Проверьте интернет.</p>';

        const warning = $('#netWarn');
        if (warning) warning.hidden = false;
        return;
    }

    const STORAGE_KEY = 'fishguide_spots_v1';
    const FAVORITES_KEY = 'fishguide_map_favorites_v1';
    const NOTES_KEY = 'fishguide_map_notes_v1';

    const waterFilter = $('#mapWaterFilter');
    const fishFilter = $('#mapFishFilter');
    const searchInput = $('#mapSearch');

    const addToggle = $('#mapAddToggle');
    const form = $('#mapSpotForm');
    const cancelForm = $('#mapCancelForm');
    const resetFilters = $('#mapResetFilters');
    const favOnlyToggle = $('#mapFavOnly');
    const favCount = $('#mapFavCount');

    const spotIdInput = $('#mapSpotId');
    const spotNameInput = $('#mapSpotName');
    const spotWaterInput = $('#mapSpotWater');
    const spotFishInput = $('#mapSpotFish');
    const spotDescriptionInput = $('#mapSpotDescription');
    const spotNotesInput = $('#mapSpotNotes');

    const coordinatesText = $('#mapSpotCoordinates');
    const formTitle = $('#mapFormTitle');
    const emptyMessage = $('#mapEmpty');
    const resultCount = $('#mapResultCount');

    let userSpots = loadSpots();
    let favoriteIds = loadFavoriteIds();
    let notesMap = loadNotes();
    let favOnly = false;
    let markers = [];
    let selectedCoordinates = null;
    let addingMode = false;
    let activePopup = null;

    const map = new maplibregl.Map({
        container: 'map',
        style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
        center: [82.92, 55.02],
        zoom: 8,
        pitch: 35,
        bearing: -15
    });

    map.addControl(
        new maplibregl.NavigationControl(),
        'top-right'
    );

    // Сдвигает открытый попап внутрь карты.
    // Смещение задаётся через margin: MapLibre при движении карты
    // каждый кадр переписывает style.transform попапа, а margin не трогает.
    // Расчёт идёт от естественной позиции (без нашего margin), иначе
    // прижатый к краю попап на следующем кадре «считает себя внутри»
    // и сброс возвращает его за край.
    function shiftPopupIntoMap(popup) {
        if (!popup || !popup.isOpen()) return;

        const popupElement = popup.getElement();

        if (!popupElement) return;

        const prevX = Number(popupElement.dataset.mapShiftX || 0);
        const prevY = Number(popupElement.dataset.mapShiftY || 0);

        const mapRect = mapElement.getBoundingClientRect();
        const popupRect = popupElement.getBoundingClientRect();
        const margin = 10;

        // Натуральные границы попапа: без уже применённого сдвига.
        const naturalLeft = popupRect.left - prevX;
        const naturalRight = popupRect.right - prevX;
        const naturalTop = popupRect.top - prevY;
        const naturalBottom = popupRect.bottom - prevY;

        let shiftX = 0;
        let shiftY = 0;

        if (naturalLeft < mapRect.left + margin) {
            shiftX = mapRect.left + margin - naturalLeft;
        } else if (naturalRight > mapRect.right - margin) {
            shiftX = mapRect.right - margin - naturalRight;
        }

        if (naturalTop < mapRect.top + margin) {
            shiftY = mapRect.top + margin - naturalTop;
        } else if (naturalBottom > mapRect.bottom - margin) {
            shiftY = mapRect.bottom - margin - naturalBottom;
        }

        if (!shiftX && !shiftY) {
            if (prevX || prevY) resetPopupShift(popupElement);
            return;
        }

        popupElement.dataset.mapShiftX = String(shiftX);
        popupElement.dataset.mapShiftY = String(shiftY);
        popupElement.style.translate = `${shiftX}px ${shiftY}px`;

        // Форма заметки внутри попапа могла увеличить его высоту.
        const newRect = popupElement.getBoundingClientRect();
        if (newRect.bottom > mapRect.bottom - margin) {
            popupElement.classList.add('map-popup--scroll');
        }
    }

    function resetPopupShift(popupElement) {
        popupElement.style.translate = '';
        popupElement.classList.remove('map-popup--scroll');
        delete popupElement.dataset.mapShiftX;
        delete popupElement.dataset.mapShiftY;
    }

    // После движения карты попап переезжает вместе с меткой —
    // пересчитываем сдвиг на следующем кадре, когда MapLibre
    // уже обновил его transform.
    map.on('move', () => {
        if (!activePopup) return;

        const popup = activePopup;

        requestAnimationFrame(() => shiftPopupIntoMap(popup));
    });

    // Финальный пересчёт: последний кадр перетаскивания может прийти
    // раньше, чем MapLibre обновит transform попапа.
    const settlePopup = () => {
        if (!activePopup) return;

        const popup = activePopup;

        requestAnimationFrame(() => shiftPopupIntoMap(popup));
    };

    map.on('moveend', settlePopup);
    map.on('zoomend', settlePopup);

    function createId() {
        return 'spot-' + Date.now() + '-' +
            Math.random().toString(36).slice(2, 9);
    }

    function loadSpots() {
        try {
            const saved = JSON.parse(
                localStorage.getItem(STORAGE_KEY) || '[]'
            );

            if (!Array.isArray(saved)) return [];

            return saved
                .filter(spot =>
                    spot &&
                    typeof spot.name === 'string' &&
                    Array.isArray(spot.coords) &&
                    spot.coords.length === 2 &&
                    spot.coords.every(Number.isFinite)
                )
                .map(spot => ({
                    ...spot,
                    id: spot.id || createId(),
                    fish: Array.isArray(spot.fish) ? spot.fish : []
                }));
        } catch {
            return [];
        }
    }

    function saveSpots() {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(userSpots)
            );
            return true;
        } catch (error) {
            console.error('Не удалось сохранить метки:', error);
            alert('Не удалось сохранить метку. Проверьте настройки браузера.');
            return false;
        }
    }

    function loadFavoriteIds() {
        try {
            const saved = JSON.parse(
                localStorage.getItem(FAVORITES_KEY) || '[]'
            );
            return new Set(
                Array.isArray(saved)
                    ? saved.filter(id => typeof id === 'string')
                    : []
            );
        } catch {
            return new Set();
        }
    }

    function saveFavoriteIds() {
        try {
            localStorage.setItem(
                FAVORITES_KEY,
                JSON.stringify([...favoriteIds])
            );
        } catch { /* хранилище недоступно */ }
    }

    function loadNotes() {
        try {
            const saved = JSON.parse(
                localStorage.getItem(NOTES_KEY) || '{}'
            );
            if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
                return {};
            }
            const clean = {};
            Object.keys(saved).forEach(key => {
                if (typeof saved[key] === 'string' && saved[key].trim()) {
                    clean[key] = saved[key].trim().slice(0, 300);
                }
            });
            return clean;
        } catch {
            return {};
        }
    }

    function saveNotes() {
        try {
            localStorage.setItem(NOTES_KEY, JSON.stringify(notesMap));
        } catch { /* хранилище недоступно */ }
    }

    // Стабильный ключ места: у стандартных и своих точек есть id.
    function spotUid(spot) {
        return spot.id || ('default-' + String(spot.name || '').trim());
    }

    function getNote(spot) {
        const uid = spotUid(spot);
        if (notesMap[uid]) return notesMap[uid];
        return typeof spot.notes === 'string' ? spot.notes : '';
    }

    function setNote(spot, value) {
        const uid = spotUid(spot);
        const text = String(value || '').trim().slice(0, 300);
        if (text) notesMap[uid] = text;
        else delete notesMap[uid];
        saveNotes();
    }

    function escapeHTML(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        })[char]);
    }

    function normalize(value) {
        return String(value || '').trim().toLocaleLowerCase('ru');
    }

    function getFishList() {
        const allSpots = [
            ...(Array.isArray(DEFAULT_SPOTS) ? DEFAULT_SPOTS : []),
            ...userSpots
        ];

        const fishMap = new Map();

        allSpots.forEach(spot => {
            (Array.isArray(spot.fish) ? spot.fish : []).forEach(fish => {
                const name = String(fish).trim();
                const key = normalize(name);

                if (key && !fishMap.has(key)) {
                    fishMap.set(key, name);
                }
            });
        });

        return [...fishMap.values()].sort((a, b) => a.localeCompare(b, 'ru'));
    }

    function updateFishFilter() {
        const previousValue = fishFilter.value;
        const fishList = getFishList();

        fishFilter.innerHTML =
            '<option value="">Все рыбы</option>';

        fishList.forEach(fish => {
            const option = document.createElement('option');
            option.value = fish;
            option.textContent = fish;
            fishFilter.appendChild(option);
        });

        if (fishList.includes(previousValue)) {
            fishFilter.value = previousValue;
        }
    }

    function updateFavUI() {
        if (favCount) favCount.textContent = favoriteIds.size ? String(favoriteIds.size) : '';
        if (favOnlyToggle) {
            favOnlyToggle.classList.toggle('active', favOnly);
            favOnlyToggle.setAttribute('aria-pressed', String(favOnly));
        }
    }

    function matchesFilters(spot, uid) {
        const selectedWater = normalize(waterFilter.value);
        const selectedFish = fishFilter.value;
        const search = normalize(searchInput.value);

        const waterMatches =
            !selectedWater ||
            normalize(spot.waterType) === selectedWater;

        const fishMatches =
            !selectedFish ||
            (spot.fish || []).some(
                fish => normalize(fish) === normalize(selectedFish)
            );

        const searchMatches =
            !search ||
            normalize(spot.name).includes(search) ||
            normalize(spot.description).includes(search) ||
            normalize(getNote(spot)).includes(search);

        const favMatches = !favOnly || favoriteIds.has(uid);

        return waterMatches && fishMatches && searchMatches && favMatches;
    }

    function createPopupContent(spot, isUser, uid) {
        const fish = Array.isArray(spot.fish) ? spot.fish : [];
        const note = getNote(spot);
        const isFav = favoriteIds.has(uid);

        return `
            <div class="map-popup" data-uid="${escapeHTML(uid)}">
                <h3>${escapeHTML(spot.name)}</h3>

                ${spot.approximate ? `
                    <p class="map-approx">
                        Точка ориентировочная: показан примерный район водоёма,
                        а не проверенное место лова.
                    </p>
                ` : ''}

                <p>
                    <b>Тип водоёма:</b>
                    ${escapeHTML(spot.waterType || 'Не указан')}
                </p>

                <p>
                    <b>Рыбы:</b>
                    ${fish.map(escapeHTML).join(', ') || 'Не указаны'}
                </p>

                <p>${escapeHTML(
                    spot.description || 'Описание отсутствует.'
                )}</p>

                ${note ? `
                    <div class="map-popup-note">
                        <b>Моя заметка:</b>
                        <span>${escapeHTML(note)}</span>
                    </div>
                ` : ''}

                <div class="map-popup-actions">
                    <button type="button"
                            class="map-fav-btn${isFav ? ' active' : ''}"
                            data-fav="${escapeHTML(uid)}"
                            aria-pressed="${isFav}">
                        ${isFav ? '★ В избранном' : '☆ В избранное'}
                    </button>

                    <button type="button"
                            data-note="${escapeHTML(uid)}">
                        ${note ? '✎ Изменить заметку' : '✎ Добавить заметку'}
                    </button>

                    ${isUser ? `
                        <button type="button"
                                data-edit="${escapeHTML(spot.id)}">
                            Изменить
                        </button>

                        <button type="button"
                                data-delete="${escapeHTML(spot.id)}">
                            Удалить
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }

    function clearMarkers() {
        markers.forEach(marker => marker.remove());
        markers = [];
    }

    function findSpotByUid(uid) {
        const defaults = Array.isArray(DEFAULT_SPOTS) ? DEFAULT_SPOTS : [];
        const fromDefault = defaults.find(spot => spotUid(spot) === uid);
        if (fromDefault) return fromDefault;
        return userSpots.find(spot => spotUid(spot) === uid) || null;
    }

    function renderMarkers() {
        clearMarkers();
        activePopup = null;

        const defaultSpots = Array.isArray(DEFAULT_SPOTS)
            ? DEFAULT_SPOTS
            : [];

        const visibleSpots = [
            ...defaultSpots.map(spot => ({
                ...spot,
                isUser: false,
                uid: spotUid(spot)
            })),
            ...userSpots.map(spot => ({
                ...spot,
                notes: getNote(spot),
                isUser: true,
                uid: spotUid(spot)
            }))
        ].filter(spot => matchesFilters(spot, spot.uid));

        visibleSpots.forEach(spot => {
            if (
                !Array.isArray(spot.coords) ||
                spot.coords.length !== 2 ||
                !spot.coords.every(Number.isFinite)
            ) return;

            const element = document.createElement('div');

            element.className = spot.isUser
                ? 'map-marker map-marker-user'
                : 'map-marker';

            if (favoriteIds.has(spot.uid)) {
                element.classList.add('map-marker-fav');
            }

            element.title = spot.name;

            const popup = new maplibregl.Popup({
                offset: 22,
                closeButton: true,
                maxWidth: '300px'
            })
            .setHTML(createPopupContent(spot, spot.isUser, spot.uid));

            popup.on('open', () => {
                activePopup = popup;

                resetPopupShift(popup.getElement());

                requestAnimationFrame(() => shiftPopupIntoMap(popup));
            });

            popup.on('close', () => {
                const popupElement = popup.getElement();

                if (popupElement) resetPopupShift(popupElement);

                if (activePopup === popup) activePopup = null;
            });

            const marker = new maplibregl.Marker({ element })
                .setLngLat(spot.coords)
                .setPopup(popup)
                .addTo(map);

            markers.push(marker);
        });

        if (emptyMessage) {
            emptyMessage.hidden = visibleSpots.length !== 0;
            if (visibleSpots.length === 0) {
                emptyMessage.textContent = favOnly && favoriteIds.size === 0
                    ? 'В избранном пока нет мест: откройте метку и нажмите «☆ В избранное».'
                    : 'Места не найдены.';
            }
        }

        if (resultCount) {
            resultCount.textContent =
                `Найдено мест: ${visibleSpots.length}`;
        }

        updateFavUI();
    }

    function refreshMap() {
        updateFishFilter();
        renderMarkers();
    }

    function openForm(spot = null) {
        form.hidden = false;

        if (spot) {
            formTitle.textContent = 'Редактировать место';
            spotIdInput.value = spot.id;
            spotNameInput.value = spot.name;
            spotWaterInput.value = spot.waterType || 'Река';
            spotFishInput.value = (spot.fish || []).join(', ');
            spotDescriptionInput.value = spot.description || '';
            if (spotNotesInput) spotNotesInput.value = getNote(spot);
            selectedCoordinates = [...spot.coords];

            coordinatesText.textContent =
                `Координаты: ${selectedCoordinates.join(', ')}`;
        } else {
            form.reset();
            formTitle.textContent = 'Добавить своё место';
            spotIdInput.value = '';
            selectedCoordinates = null;

            coordinatesText.textContent =
                'Теперь нажмите на нужное место на карте.';
        }

        form.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest'
        });
    }

    function closeForm() {
        form.hidden = true;
        form.reset();
        selectedCoordinates = null;
        addingMode = false;
        addToggle.textContent = '+ Добавить метку';
    }

    function handleFormSubmit(event) {
        event.preventDefault();

        if (!selectedCoordinates) {
            alert('Сначала выберите координаты на карте.');
            return;
        }

        const name = spotNameInput.value.trim();

        if (!name) return;

        const id = spotIdInput.value;

        const spot = {
            id: id || createId(),
            name,
            coords: selectedCoordinates,
            waterType: spotWaterInput.value,
            fish: spotFishInput.value
                .split(',')
                .map(fish => fish.trim())
                .filter(Boolean),
            description: spotDescriptionInput.value.trim()
        };

        const previousSpots = [...userSpots];

        if (id) {
            const index = userSpots.findIndex(item => item.id === id);
            if (index === -1) return;
            userSpots[index] = spot;
        } else {
            userSpots.push(spot);
        }

        if (!saveSpots()) {
            userSpots = previousSpots;
            return;
        }

        if (spotNotesInput) setNote(spot, spotNotesInput.value);

        closeForm();
        refreshMap();
    }

    // Редактор заметки прямо в попапе.
    function openNoteEditor(uid, popupElement) {
        if (!popupElement) return;
        const box = popupElement.querySelector('.map-popup');
        if (!box) return;
        if (box.querySelector('.map-note-form')) {
            box.querySelector('.map-note-form textarea')?.focus();
            return;
        }

        const spot = findSpotByUid(uid);
        if (!spot) return;

        const editor = document.createElement('div');
        editor.className = 'map-note-form';
        editor.innerHTML = `
            <label for="mapNoteText">Заметка к месту (до 300 символов)</label>
            <textarea id="mapNoteText" maxlength="300" rows="3"
                placeholder="Например: клюёт на мотыля у коряг, лучше утром"></textarea>
            <div class="map-note-actions">
                <button type="button" class="map-note-save" data-note-save="${escapeHTML(uid)}">Сохранить</button>
                <button type="button" data-note-cancel="true">Отмена</button>
            </div>
        `;
        editor.querySelector('textarea').value = getNote(spot);
        box.appendChild(editor);
        editor.querySelector('textarea').focus();
        if (activePopup) requestAnimationFrame(() => shiftPopupIntoMap(activePopup));
    }

    function setupEvents() {
        waterFilter.addEventListener('change', renderMarkers);
        fishFilter.addEventListener('change', renderMarkers);
        searchInput.addEventListener('input', renderMarkers);

        favOnlyToggle?.addEventListener('click', () => {
            favOnly = !favOnly;
            renderMarkers();
        });

        resetFilters.addEventListener('click', () => {
            waterFilter.value = '';
            fishFilter.value = '';
            searchInput.value = '';
            favOnly = false;
            renderMarkers();
        });

        addToggle.addEventListener('click', () => {
            addingMode = !addingMode;

            if (addingMode) {
                openForm();
                addToggle.textContent = 'Выбор места на карте...';
            } else {
                closeForm();
            }
        });

        cancelForm.addEventListener('click', closeForm);
        form.addEventListener('submit', handleFormSubmit);

        map.on('click', event => {
            const target = event.originalEvent?.target;
            if (target?.closest?.('.map-marker, .maplibregl-popup')) return;

            if (!addingMode || !form || form.hidden) return;

            selectedCoordinates = [
                event.lngLat.lng,
                event.lngLat.lat
            ];

            coordinatesText.textContent =
                `Выбраны координаты: ${selectedCoordinates[0].toFixed(5)}, ${selectedCoordinates[1].toFixed(5)}`;
        });

        document.addEventListener('click', event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;

            const favButton = target.closest('[data-fav]');
            if (favButton) {
                const uid = favButton.dataset.fav;
                if (favoriteIds.has(uid)) favoriteIds.delete(uid);
                else favoriteIds.add(uid);
                saveFavoriteIds();
                renderMarkers();
                return;
            }

            const noteButton = target.closest('[data-note]');
            if (noteButton) {
                openNoteEditor(
                    noteButton.dataset.note,
                    noteButton.closest('.maplibregl-popup')
                );
                return;
            }

            const noteSave = target.closest('[data-note-save]');
            if (noteSave) {
                const uid = noteSave.dataset.noteSave;
                const popupElement = noteSave.closest('.maplibregl-popup');
                const textarea = popupElement?.querySelector('.map-note-form textarea');
                const spot = findSpotByUid(uid);
                if (!spot || !textarea) return;
                setNote(spot, textarea.value);
                // Если это своя метка, дублируем заметку в её записи.
                const userSpot = userSpots.find(item => spotUid(item) === uid);
                if (userSpot && !saveSpotsWithNote(userSpot, textarea.value)) return;
                renderMarkers();
                return;
            }

            if (target.closest('[data-note-cancel]')) {
                target.closest('.map-note-form')?.remove();
                if (activePopup) requestAnimationFrame(() => shiftPopupIntoMap(activePopup));
                return;
            }

            const editButton = target.closest('[data-edit]');
            const deleteButton = target.closest('[data-delete]');

            if (editButton) {
                const spot = userSpots.find(
                    item => item.id === editButton.dataset.edit
                );

                if (spot) {
                    addingMode = false;
                    openForm(spot);
                    addToggle.textContent = '+ Добавить метку';
                }
            }

            if (deleteButton) {
                const id = deleteButton.dataset.delete;
                const index = userSpots.findIndex(
                    item => item.id === id
                );

                if (index === -1) return;

                if (!confirm('Удалить эту метку?')) return;

                const removed = userSpots.splice(index, 1)[0];

                if (!saveSpots()) {
                    userSpots.splice(index, 0, removed);
                    return;
                }

                favoriteIds.delete(id);
                saveFavoriteIds();
                delete notesMap[id];
                saveNotes();

                refreshMap();
            }
        });
    }

    // Сохранение заметки в запись своей метки (на случай, если общий
    // список заметок очистят отдельно).
    function saveSpotsWithNote(spot, value) {
        spot.notes = String(value || '').trim().slice(0, 300);
        return saveSpots();
    }

    map.on('load', () => {
        setupEvents();
        refreshMap();
    });

    map.on('error', event => {
        console.error('Ошибка карты:', event.error);
    });

    const warning = $('#netWarn');
    if (warning) {
        warning.hidden = true;
    }
})();
