// ==========================================
// ОСНОВНАЯ ЛОГИКА САЙТА
// Блоки: карточки рыб, поиск, календарь, правила,
// FAQ, викторина, журнал уловов.
// Данные лежат в data.js, силуэты — в fish-svg.js.
// ==========================================

const $ = (sel) => document.querySelector(sel);

// Экранирование текста для вставки в innerHTML (данные свои, но на всякий случай)
function esc(str) {
    return String(str).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// Латинское название в нижнем регистре — ключ для EXTRA_DETAILS и RED_BOOK_NSO.
function normalizeLatin(value) {
    return String(value || '').trim().toLowerCase();
}

// Небольшие опечатки в названии не должны мешать поиску.
function searchMatches(value, query) {
    const normalize = s => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
    const text = normalize(value);
    const q = normalize(query);
    if (!q || text.includes(q)) return true;
    if (q.length < 4 || q.length > 32 || /\s/.test(q)) return false;
    return text.split(/[^a-zа-я]+/i).some(word => {
        if (Math.abs(word.length - q.length) > 1) return false;
        let previous = Array.from({ length: q.length + 1 }, (_, i) => i);
        for (let i = 0; i < word.length; i++) {
            const row = [i + 1];
            for (let j = 0; j < q.length; j++) {
                row.push(Math.min(row[j] + 1, previous[j + 1] + 1, previous[j] + (word[i] === q[j] ? 0 : 1)));
            }
            previous = row;
        }
        return previous[q.length] <= 1;
    });
}

// Данные Красной книги Новосибирской области для вида (или null).
function getRedBookInfo(fish) {
    if (!fish || typeof RED_BOOK_NSO === 'undefined') return null;
    return RED_BOOK_NSO[normalizeLatin(fish.latin)] || null;
}

// Бейдж «Красная книга НСО» для карточки или окна.
function redBookBadge(fish) {
    const info = getRedBookInfo(fish);
    if (!info) return '';
    return `<span class="tag tag-redbook" title="Красная книга Новосибирской области, категория ${esc(info.category)}">Красная книга НСО</span>`;
}

// Пояснение о статусе в Красной книге НСО.
function redBookNote(fish) {
    const info = getRedBookInfo(fish);
    if (!info) return '';
    const parts = [`Вид внесён в Красную книгу Новосибирской области: ${info.name}, категория ${info.category} (${info.categoryText}).`];
    if (info.note) parts.push(info.note);
    parts.push('Ловить и заготавливать его запрещено, пойманную рыбу сразу отпускайте.');
    return `<p class="redbook-note">${esc(parts.join(' '))}</p>`;
}

// ---------- 1. Карточки рыб: фильтр + поиск ----------
let currentFilter = 'all';
let searchQuery = '';
let currentRegion = 'nsk';
let extraStatusFilter = 'all';
let waterFilterValue = '';
let seasonFilterValue = '';
const FISH_PAGE_SIZE = 12;
let renderLimit = FISH_PAGE_SIZE;
let lastFishListLength = 0;

// Сезоны для фильтра карточек: месяцы 0–11 и корень слова для описаний доп. видов.
const SEASON_FILTERS = {
    winter: { label: 'Зима', months: [11, 0, 1], re: /зим/ },
    spring: { label: 'Весна', months: [2, 3, 4], re: /весн/ },
    summer: { label: 'Лето', months: [5, 6, 7], re: /лет/ },
    autumn: { label: 'Осень', months: [8, 9, 10], re: /осен/ }
};

// Водоём и сезон для дополнительного вида определяются по тексту описания.
// Это приблизительно: у компактных карточек без описания фильтр их скрывает.
function extraWaterMatches(fish, water) {
    const text = `${fish.habitat || ''} ${fish.description || ''}`.toLowerCase();
    if (!text.trim()) return false;
    if (water === 'Водохранилище') return /водохранилищ/.test(text);
    if (water === 'Озеро') return /оз[её]р|озер|пруд|стариц/.test(text);
    if (water === 'Река') return /рек|приток|течен|ручей|перекат|проток/.test(text);
    return true;
}

function extraSeasonMatches(fish, seasonKey) {
    const def = SEASON_FILTERS[seasonKey];
    const text = String(fish.season || '').toLowerCase();
    if (!def) return true;
    if (!text.trim()) return false;
    if (/круглый год/.test(text)) return true;
    // «С весны до осени» и похожие диапазоны захватывают и лето.
    if (seasonKey === 'summer' && /весн/.test(text) && /осен/.test(text)) return true;
    return def.re.test(text);
}

function mainSeasonMatches(fish, seasonKey) {
    const def = SEASON_FILTERS[seasonKey];
    if (!def || !Array.isArray(fish.activity)) return true;
    return def.months.some(m => (fish.activity[m] || 0) >= 2);
}

// Короткая подпись об источнике и характере сведений.
function sourceTag(text, hint) {
    return `<span class="tag tag-source" title="${esc(hint)}">${esc(text)}</span>`;
}

// Избранное хранится в браузере.
const FAVORITES_KEY = 'fishguide_favorites_v1';
let favoriteIds = new Set();
let favoritesOnly = false;

function loadFavorites() {
    try {
        const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY));
        favoriteIds = new Set(Array.isArray(raw) ? raw.filter(x => typeof x === 'string') : []);
    } catch (e) {
        favoriteIds = new Set();
    }
}

function saveFavorites() {
    try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favoriteIds]));
    } catch (e) { /* хранилище недоступно */ }
}

function updateFavUI() {
    document.querySelectorAll('.fav-btn').forEach(btn => {
        const on = favoriteIds.has(btn.dataset.favId);
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', (on ? 'Убрать из избранного: ' : 'Добавить в избранное: ') + (btn.dataset.favName || ''));
        btn.title = on ? 'Убрать из избранного' : 'В избранное';
        btn.textContent = on ? '★' : '☆';
    });
    const count = $('#favCount');
    if (count) count.textContent = favoriteIds.size ? String(favoriteIds.size) : '';
    const toggle = $('#favToggle');
    if (toggle) {
        toggle.classList.toggle('active', favoritesOnly);
        toggle.setAttribute('aria-pressed', String(favoritesOnly));
    }
}

function toggleFavorite(id) {
    if (!id) return;
    if (favoriteIds.has(id)) favoriteIds.delete(id);
    else favoriteIds.add(id);
    saveFavorites();
    updateFavUI();
    if (favoritesOnly) {
        renderLimit = FISH_PAGE_SIZE;
        renderFish();
    }
}

// Кнопка-звёздочка на карточке.
function favBtn(fish) {
    const on = favoriteIds.has(fish.id);
    return `<button type="button" class="fav-btn${on ? ' active' : ''}" data-fav-id="${esc(fish.id)}" data-fav-name="${esc(fish.name)}" aria-pressed="${on}" aria-label="${on ? 'Убрать из избранного: ' : 'Добавить в избранное: '}${esc(fish.name)}" title="${on ? 'Убрать из избранного' : 'В избранное'}">${on ? '★' : '☆'}</button>`;
}

// Объединённая база без повторов по латинскому названию.
const ALL_FISH = (() => {
    const normalize = value => String(value || '').trim().toLowerCase();

    const extraSource = typeof FISH_EXTRA !== 'undefined' ? FISH_EXTRA : [];

    // У 16 подробных видов нет поля family/order — берём их из доп. базы
    // по латинскому названию, иначе поиск по семейству их не находит.
    const extraByLatin = new Map(extraSource.map(f => [normalize(f.latin), f]));

    const familyFallback = {
        'aspius aspius': 'Leuciscidae' // в iNaturalist вид называется Leuciscus aspius
    };

    const main = FISH.map(fish => {
        const latin = normalize(fish.latin);
        const info = extraByLatin.get(latin);

        return {
            ...fish,
            family: fish.family || (info && info.family) || familyFallback[latin] || '',
            order: fish.order || (info && info.order) || '',
            sourceType: 'main'
        };
    });

    const knownLatin = new Set(main.map(f => normalize(f.latin)));

    const extra = extraSource
        .filter(fish => {
            const latin = normalize(fish.latin);
            if (!latin || knownLatin.has(latin)) return false;
            knownLatin.add(latin);
            return true;
        })
        .map(fish => {
            // Подробные описания популярных видов лежат в EXTRA_DETAILS (data.js).
            const details = typeof EXTRA_DETAILS !== 'undefined'
                ? EXTRA_DETAILS[normalize(fish.latin)]
                : null;
            return {
                ...fish,
                ...(details || {}),
                hasDetails: Boolean(details && details.look),
                sourceType: 'extra'
            };
        });

    return [...main, ...extra];
})();

// Локальные фото для дополнительных видов НСО (скачаны в img/fish-extra/).
ALL_FISH.forEach(fish => {
    if (fish.sourceType !== 'extra' || !(fish.region || []).includes('nsk')) return;
    if (!fish.photo || !/^https?:\/\//i.test(fish.photo)) return;
    const ext = /\.png(?:\?|$)/i.test(fish.photo) ? 'png' : 'jpg';
    fish.photo = `img/fish-extra/${encodeURIComponent(fish.id)}.${ext}`;
});

// Силуэт для дополнительных видов по семейству.
function getExtraFishShape(fish) {
    const family = String(fish.family || '').toLowerCase();

    if (family.includes('salmonidae')) return 'salmon';
    if (family.includes('acipenseridae')) return 'sturgeon';
    if (family.includes('percidae')) return 'perch';
    if (family.includes('esocidae')) return 'pike';

    return 'roach';
}

// Статус дополнительного вида в Новосибирской области.
const EXTRA_STATUS_LABELS = {
    confirmed: 'Подтверждён',
    rare: 'Редкий',
    introduced: 'Вселённый',
    uncertain: 'Требует проверки'
};

// Для видов, известных только по России, статус в НСО не определён.
function getExtraStatusLabel(fish) {
    if ((fish.region || []).includes('nsk')) {
        return EXTRA_STATUS_LABELS[fish.status] || 'Статус не указан';
    }
    return 'В России';
}

// Силуэт дополнительного вида: форма по семейству, единый цвет.
function extraFishSVG(fish) {
    return fishSVG({
        ...fish,
        shape: getExtraFishShape(fish),
        color: '#789b83'
    });
}

// Фото из iNaturalist, если оно есть и лицензия позволяет показ; иначе силуэт.
function extraFishMedia(fish) {
    // Внешние фотографии не загружаем без проверки лицензии.
    if (fish.photo && !/^https?:|^\/\//i.test(fish.photo)) {
        return `<img class="fish-photo" src="${esc(fish.photo)}" alt="${esc(fish.name)}" loading="lazy" data-id="${esc(fish.id)}">`;
    }
    return extraFishSVG(fish);
}

function renderFish() {
    const grid = $('#fishGrid');
    const empty = $('#fishEmpty');
    if (!grid) return;

    const q = searchQuery.trim().toLowerCase();

    const regionFish = currentRegion === 'nsk'
        ? ALL_FISH.filter(f => f.sourceType === 'main' ||
            (f.region || []).includes('nsk'))
        : ALL_FISH;

    // Групповой фильтр применяется к подробным карточкам,
    // фильтр статуса — к дополнительным видам.
    const list = regionFish.filter(f => {
        const isMain = f.sourceType !== 'extra';

        // Групповой фильтр не скрывает доп. виды: у них нет такой классификации.
        const byGroup = currentFilter === 'all' || !isMain
            ? true
            : f.group === currentFilter;

        const byExtraStatus = isMain || extraStatusFilter === 'all'
            ? true
            : f.status === extraStatusFilter;

        const bySearch = !q || [
            f.name,
            f.latin,
            f.family,
            f.look,
            f.habitat,
            f.lure
        ].some(value => searchMatches(value, q));

        const byFavorite = !favoritesOnly || favoriteIds.has(f.id);

        const byWater = !waterFilterValue || (isMain
            ? Array.isArray(f.water) && f.water.includes(waterFilterValue)
            : extraWaterMatches(f, waterFilterValue));

        const bySeason = !seasonFilterValue || (isMain
            ? mainSeasonMatches(f, seasonFilterValue)
            : extraSeasonMatches(f, seasonFilterValue));

        return byGroup && byExtraStatus && bySearch && byFavorite && byWater && bySeason;
    });

    lastFishListLength = list.length;
    const carouselMode = isMobileViewport() && grid.classList.contains('fish-carousel');
    const visible = carouselMode ? list : list.slice(0, renderLimit);
    const prevScroll = grid.scrollLeft;

    grid.innerHTML = visible.map(fish => {
        // Полная карточка из основной базы.
        if (fish.sourceType !== 'extra') {
            const banned = fish.group === 'protected';

            return `
            <article class="glass-card fish-card" data-id="${esc(fish.id)}" tabindex="0" aria-label="Открыть карточку: ${esc(fish.name)}">
                ${favBtn(fish)}
                <div class="fish-svg-wrap">${fishMedia(fish)}</div>
                ${fish.credit ? `<small class="credit">${esc(fish.credit)}${fish.creditUrl ? ` · <a href="${esc(fish.creditUrl)}" target="_blank" rel="noopener noreferrer">Оригинал и лицензия</a>` : ''}</small>` : ''}
                <div class="fish-name">
                    <h3>${esc(fish.name)}</h3>
                    <span class="fish-latin">${esc(fish.latin)}</span>
                </div>
                <div class="tag-row">
                    <span class="tag tag-${fish.group}">${GROUP_LABELS[fish.group]}</span>
                    ${redBookBadge(fish)}
                    ${sourceTag('Ориентировочно', DATA_NOTES.main)}
                </div>
                <p><strong>Как выглядит:</strong> ${esc(fish.look)}</p>
                <p><strong>Где искать:</strong> ${esc(fish.habitat)}</p>
                <p><strong>Чем ловить:</strong> ${esc(fish.lure)}</p>
                <p class="${banned ? 'ban' : ''}"><strong>Сезон:</strong> ${esc(fish.season)}</p>
                <p><strong>Размер:</strong> ${esc(fish.size)}</p>
                <p class="fun-fact"><strong>Интересно:</strong> ${esc(fish.facts)}</p>
                <p class="fish-source fish-source-approx" title="${esc(DATA_NOTES.main)}">Сводка по литературе · сроки и размеры ориентировочные</p>
            </article>`;
        }

        // Карточка дополнительного вида: с подробным описанием, если оно есть.
        if (fish.hasDetails) {
            return `
            <article class="glass-card fish-card fish-extra-card fish-detailed-card" data-id="${esc(fish.id)}" tabindex="0" aria-label="Открыть карточку: ${esc(fish.name)}">
                ${favBtn(fish)}
                <div class="fish-svg-wrap">${extraFishMedia(fish)}</div>
                ${fish.photo ? `<small class="credit">Фото: ${esc(fish.photoCredit)}</small>` : ''}
                <div class="fish-name">
                    <h3>${esc(fish.name)}</h3>
                    <span class="fish-latin">${esc(fish.latin)}</span>
                </div>
                <div class="tag-row">
                    <span class="tag tag-extra">${esc(getExtraStatusLabel(fish))}</span>
                    ${redBookBadge(fish)}
                    ${sourceTag('Ориентировочно', DATA_NOTES.extraDetails)}
                </div>
                <p><strong>Как выглядит:</strong> ${esc(fish.look)}</p>
                <p><strong>Где искать:</strong> ${esc(fish.habitat)}</p>
                <p><strong>Чем ловить:</strong> ${esc(fish.lure)}</p>
                <p class="${fish.ban ? 'ban' : ''}"><strong>Сезон:</strong> ${esc(fish.season)}</p>
                <p><strong>Размер:</strong> ${esc(fish.size)}</p>
                ${fish.ban ? `<p class="ban"><strong>Запрет:</strong> ${esc(fish.ban)}</p>` : ''}
                <p class="fun-fact"><strong>Семейство:</strong> ${esc(fish.family || 'не указано')} · <a href="${esc(fish.url)}" target="_blank" rel="noopener">iNaturalist</a></p>
                <p class="fish-source fish-source-approx" title="${esc(DATA_NOTES.extraDetails)}">Сводка по литературе · фото iNaturalist</p>
            </article>`;
        }

        // Компактная карточка дополнительного вида.
        return `
        <article class="glass-card fish-card fish-extra-card" data-id="${esc(fish.id)}" tabindex="0" aria-label="Открыть карточку: ${esc(fish.name)}">
            ${favBtn(fish)}
            <div class="fish-svg-wrap">${extraFishMedia(fish)}</div>
            ${fish.photo ? `<small class="credit">Фото: ${esc(fish.photoCredit)}</small>` : ''}
            <div class="fish-name">
                <h3>${esc(fish.name)}</h3>
                <span class="fish-latin">${esc(fish.latin)}</span>
            </div>
            <div class="tag-row">
                <span class="tag tag-extra">${esc(getExtraStatusLabel(fish))}</span>
                ${redBookBadge(fish)}
                ${sourceTag('Источник: iNaturalist', DATA_NOTES.extraShort)}
            </div>
            <p><strong>Семейство:</strong> ${esc(fish.family)}</p>
            <p><strong>Отряд:</strong> ${esc(fish.order)}</p>
            <p><strong>Наблюдений:</strong> ${Number(fish.obs) || 0}</p>
            <p class="fish-source">
                <a href="${esc(fish.url)}" target="_blank" rel="noopener">Источник: iNaturalist</a>
            </p>
            <p class="fish-source fish-source-approx fish-source-note" title="${esc(DATA_NOTES.extraShort)}">Только данные iNaturalist · описание не заполнено</p>
        </article>`;
    }).join('');
    grid.scrollLeft = prevScroll;
    if (carouselMode) requestAnimationFrame(updateCarouselCounter);

    // Fallback фото: если картинка не загрузилась, показываем силуэт.
    grid.querySelectorAll('img.fish-photo').forEach(img => {
        img.addEventListener('error', () => {
            const fish = ALL_FISH.find(f => f.id === img.dataset.id);
            if (!fish) return;
            img.outerHTML = fish.sourceType === 'extra' ? extraFishSVG(fish) : fishSVG(fish);
        });
    });

    if (empty) {
        empty.hidden = list.length > 0;
        if (favoritesOnly) {
            empty.textContent = favoriteIds.size === 0
                ? 'В избранном пока пусто. Нажмите ☆ на карточке рыбы, чтобы добавить её сюда.'
                : 'Среди избранных по текущим фильтрам ничего нет. Сбросьте поиск или фильтр.';
        } else if (waterFilterValue || seasonFilterValue) {
            empty.textContent = 'По выбранному водоёму и сезону ничего не найдено. Для дополнительных видов водоём и сезон определяются по тексту описания. Сбросьте фильтры или измените условия.';
        } else {
            empty.textContent = 'Ничего не найдено. Попробуйте другое название.';
        }
    }

    const hint = $('#fishFilterHint');
    if (hint) {
        const activeLabels = [];
        if (waterFilterValue) activeLabels.push(`водоём «${waterFilterValue}»`);
        if (seasonFilterValue && SEASON_FILTERS[seasonFilterValue]) {
            activeLabels.push(`сезон «${SEASON_FILTERS[seasonFilterValue].label.toLowerCase()}»`);
        }
        hint.hidden = activeLabels.length === 0;
        hint.textContent = activeLabels.length
            ? `Выбрано: ${activeLabels.join(', ')}. Для дополнительных видов водоём и сезон определяются по тексту описания (ориентировочно).`
            : '';
    }

    const moreButton = $('#showMoreFish');
    if (moreButton) {
        moreButton.hidden = carouselMode || list.length <= FISH_PAGE_SIZE;
        moreButton.textContent = list.length > renderLimit
            ? `Показать ещё ${Math.min(FISH_PAGE_SIZE, list.length - renderLimit)}`
            : 'Свернуть';
    }
}

// Фильтры подробных видов.
$('#filters')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;

    document.querySelectorAll('#filters .chip')
        .forEach(c => c.classList.remove('active'));

    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderLimit = FISH_PAGE_SIZE;
    renderFish();
});

// Фильтр дополнительных видов по статусу в НСО.
$('#extraFilters')?.addEventListener('click', e => {
    const btn = e.target.closest('.chip');
    if (!btn) return;

    document.querySelectorAll('#extraFilters .chip')
        .forEach(c => c.classList.remove('active'));

    btn.classList.add('active');
    extraStatusFilter = btn.dataset.status;
    renderLimit = FISH_PAGE_SIZE;
    renderFish();
});

// Показать только избранное.
$('#favToggle')?.addEventListener('click', () => {
    favoritesOnly = !favoritesOnly;
    renderLimit = FISH_PAGE_SIZE;
    updateFavUI();
    renderFish();
});

// Фильтр по водоёму и сезону.
$('#waterFilter')?.addEventListener('change', e => {
    waterFilterValue = e.target.value;
    renderLimit = FISH_PAGE_SIZE;
    renderFish();
    savePrefs();
});

$('#seasonFilter')?.addEventListener('change', e => {
    seasonFilterValue = e.target.value;
    renderLimit = FISH_PAGE_SIZE;
    renderFish();
    savePrefs();
});

// Сброс всех фильтров справочника.
$('#resetFishFilters')?.addEventListener('click', () => {
    currentFilter = 'all';
    extraStatusFilter = 'all';
    waterFilterValue = '';
    seasonFilterValue = '';
    favoritesOnly = false;
    searchQuery = '';
    renderLimit = FISH_PAGE_SIZE;

    const search = $('#fishSearch');
    if (search) search.value = '';
    const water = $('#waterFilter');
    if (water) water.value = '';
    const season = $('#seasonFilter');
    if (season) season.value = '';

    document.querySelectorAll('#filters .chip')
        .forEach(c => c.classList.toggle('active', c.dataset.filter === 'all'));
    document.querySelectorAll('#extraFilters .chip')
        .forEach(c => c.classList.toggle('active', c.dataset.status === 'all'));

    updateFavUI();
    renderFish();
    savePrefs();
});

// Поиск по русскому названию, латыни и семейству.
$('#fishSearch')?.addEventListener('input', e => {
    searchQuery = e.target.value;
    renderLimit = FISH_PAGE_SIZE;
    renderFish();
});

// Кнопка «Показать ещё» / «Свернуть» для сетки на ПК и списка на телефоне.
$('#showMoreFish')?.addEventListener('click', () => {
    renderLimit = renderLimit >= lastFishListLength
        ? FISH_PAGE_SIZE
        : renderLimit + FISH_PAGE_SIZE;
    renderFish();
    if (renderLimit === FISH_PAGE_SIZE) {
        $('#encyclopedia')?.scrollIntoView({ behavior: 'smooth' });
    }
});

// ---------- Вид справочника: лента на телефоне, сетка/список на ПК ----------
const MOBILE_VIEW_KEY = 'fishguide_mobile_view_v1';
let mobileView = (() => {
    try {
        return localStorage.getItem(MOBILE_VIEW_KEY) === 'list' ? 'list' : 'carousel';
    } catch (e) {
        return 'carousel';
    }
})();

function isMobileViewport() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function carouselStep() {
    const grid = $('#fishGrid');
    if (!grid) return 0;
    const card = grid.querySelector('.fish-card');
    const style = getComputedStyle(grid);
    const gap = parseFloat(style.columnGap || style.gap) || 14;
    return card ? card.getBoundingClientRect().width + gap : 0;
}

function updateCarouselCounter() {
    const grid = $('#fishGrid');
    const countEl = $('#carouselCount');
    if (!grid || !countEl) return;
    const cards = grid.querySelectorAll('.fish-card');
    const step = carouselStep();
    const index = step > 0
        ? Math.min(cards.length, Math.max(1, Math.round(grid.scrollLeft / step) + 1))
        : 1;
    countEl.textContent = cards.length ? `${index} / ${cards.length}` : '0 / 0';
    const prev = $('#carouselPrev');
    const next = $('#carouselNext');
    if (prev) prev.disabled = index <= 1;
    if (next) next.disabled = index >= cards.length;
}

function setViewButtons(active) {
    active.forEach(([id, on]) => {
        const btn = document.getElementById(id);
        btn?.classList.toggle('active', on);
        btn?.setAttribute('aria-pressed', String(on));
    });
}

function applyFishView() {
    const grid = $('#fishGrid');
    const bar = $('#carouselBar');
    if (!grid) return;
    const mobile = isMobileViewport();
    if (mobile) {
        grid.classList.toggle('fish-carousel', mobileView === 'carousel');
        grid.classList.toggle('fish-list-view', mobileView === 'list');
        setViewButtons([
            ['viewCarousel', mobileView === 'carousel'],
            ['viewGrid', false],
            ['viewList', mobileView === 'list']
        ]);
        if (bar) bar.hidden = mobileView !== 'carousel';
    } else {
        grid.classList.remove('fish-carousel');
        if (bar) bar.hidden = true;
        const list = grid.classList.contains('fish-list-view');
        setViewButtons([['viewCarousel', false], ['viewGrid', !list], ['viewList', list]]);
    }
    updateCarouselCounter();
}

function setMobileView(view) {
    mobileView = view;
    if (view === 'list') renderLimit = FISH_PAGE_SIZE;
    try {
        localStorage.setItem(MOBILE_VIEW_KEY, view);
    } catch (e) { /* хранилище недоступно */ }
    applyFishView();
    renderFish();
}

$('#viewCarousel')?.addEventListener('click', () => setMobileView('carousel'));
$('#carouselToList')?.addEventListener('click', () => setMobileView('list'));
$('#carouselPrev')?.addEventListener('click', () => {
    $('#fishGrid')?.scrollBy({ left: -carouselStep(), behavior: 'smooth' });
});
$('#carouselNext')?.addEventListener('click', () => {
    $('#fishGrid')?.scrollBy({ left: carouselStep(), behavior: 'smooth' });
});
$('#fishGrid')?.addEventListener('scroll', () => {
    if (isMobileViewport() && $('#fishGrid')?.classList.contains('fish-carousel')) {
        updateCarouselCounter();
    }
}, { passive: true });

let wasMobileViewport = isMobileViewport();
window.addEventListener('resize', () => {
    const nowMobile = isMobileViewport();
    if (nowMobile !== wasMobileViewport) {
        wasMobileViewport = nowMobile;
        applyFishView();
        renderFish();
    }
});

// Переключение региона.
$('#regionSwitch')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-region]');
    if (!btn) return;

    currentRegion = btn.dataset.region;

    document.querySelectorAll('#regionSwitch [data-region]')
        .forEach(tab => {
            const active = tab === btn;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
        });

    const note = $('#regionNote');
    if (note) {
        note.textContent = currentRegion === 'nsk'
            ? 'Показываем виды Новосибирской области. Редкие и требующие проверки виды отмечены отдельно.'
            : 'Показываем виды, зарегистрированные в России. Это не фауна Новосибирской области: в списке есть морские виды, вселенцы и единичные находки.';
    }

    // В режиме всей России фильтры скрываем: у дополнительных видов
    // нет классификации по группам, а статус в НСО для большинства не определён.
    const filters = $('#filters');
    if (filters) {
        filters.hidden = currentRegion === 'ru';

        if (currentRegion === 'ru') {
            currentFilter = 'all';
            filters.querySelectorAll('.chip')
                .forEach(c => c.classList.toggle('active', c.dataset.filter === 'all'));
        }
    }

    const extraFilters = $('#extraFilters');
    if (extraFilters) {
        extraFilters.hidden = currentRegion === 'ru';

        if (currentRegion === 'ru') {
            extraStatusFilter = 'all';
            extraFilters.querySelectorAll('.chip')
                .forEach(c => c.classList.toggle('active', c.dataset.status === 'all'));
        }
    }

    renderLimit = FISH_PAGE_SIZE;
    renderFish();
});

// ---------- 2. Календарь клёва ----------
let calendarMonth = new Date().getMonth();

function renderCalendarSummary(month) {
    const summary = $('#calendarSummary');
    if (!summary) return;
    const best = FISH.filter(f => f.activity[month] === 3).map(f => f.name);
    const closed = FISH.filter(f => f.activity[month] === 0).map(f => f.name);
    const label = month === new Date().getMonth()
        ? `Сейчас — ${MONTHS_FULL[month].toLowerCase()}.`
        : `Выбран месяц: ${MONTHS_FULL[month].toLowerCase()}.`;
    summary.innerHTML = `
        <p><strong>${label}</strong></p>
        <p>Лучший период: ${best.length ? esc(best.join(', ')) : 'нет'}.</p>
        <p>Не ловится или запрещено: ${closed.length ? esc(closed.join(', ')) : 'нет'}.</p>`;
}

function renderCalendarMobile() {
    const switcher = $('#calendarMonths');
    const box = $('#calendarMobile');
    const info = $('#calendarInfo');
    if (!switcher || !box) return;

    switcher.innerHTML = MONTHS.map((m, i) => `
        <button type="button" class="chip${i === calendarMonth ? ' active' : ''}" data-month="${i}" aria-pressed="${i === calendarMonth}">${m}</button>`
    ).join('');

    const rows = FISH
        .map(f => ({ name: f.name, lvl: f.activity[calendarMonth] || 0 }))
        .sort((a, b) => b.lvl - a.lvl || a.name.localeCompare(b.name, 'ru'));

    box.innerHTML = rows.map(r => {
        const text = `${r.name}, ${MONTHS_FULL[calendarMonth]}: ${ACTIVITY_LABELS[r.lvl]}`;
        return `
        <div class="cal-mob-row" data-text="${esc(text)}">
            <span class="cal-mob-name">${esc(r.name)}</span>
            <span class="cal-mob-lvl lvl-${r.lvl}">${esc(ACTIVITY_LABELS[r.lvl])}</span>
        </div>`;
    }).join('');

    switcher.querySelectorAll('[data-month]').forEach(btn => {
        btn.addEventListener('click', () => {
            calendarMonth = Number(btn.dataset.month);
            renderCalendarMobile();
            renderCalendarSummary(calendarMonth);
            if (info) info.textContent = '';
        });
    });
    box.querySelectorAll('.cal-mob-row').forEach(row => {
        row.addEventListener('click', () => {
            if (info) info.textContent = row.dataset.text;
        });
    });
    renderCalendarSummary(calendarMonth);
}

function renderCalendar() {
    const table = $('#calendarTable');
    if (!table) return;

    const nowMonth = new Date().getMonth();

    const head = MONTHS.map((m, i) =>
        `<th class="${i === nowMonth ? 'now' : ''}">${m}</th>`
    ).join('');

    const rows = FISH.map(fish => {
        const cells = fish.activity.map((lvl, i) => `
            <td class="cell lvl-${lvl} ${i === nowMonth ? 'now' : ''}"
                title="${esc(fish.name)}, ${MONTHS_FULL[i]}: ${ACTIVITY_LABELS[lvl]}"
                data-label="${ACTIVITY_LABELS[lvl]}"></td>`
        ).join('');
        return `<tr><td class="name">${esc(fish.name)}</td>${cells}</tr>`;
    }).join('');

    table.innerHTML = `
        <thead><tr><th class="left">Рыба</th>${head}</tr></thead>
        <tbody>${rows}</tbody>`;

    renderCalendarSummary(nowMonth);

    // Интерактивность: клик по месяцу показывает подсказку
    const info = $('#calendarInfo');
    table.querySelectorAll('td.cell').forEach(cell => {
        cell.addEventListener('click', () => {
            if (info) info.textContent = `${cell.title}`;
        });
    });
    renderCalendarMobile();
}

// ---------- 3. Правила ----------
function renderRules() {
    const grid = $('#rulesGrid');
    if (!grid) return;
    grid.innerHTML = RULES.map(r => `
        <div class="glass-card">
            <h3>${r.icon} ${esc(r.title)}</h3>
            <p>${esc(r.text)}</p>
        </div>`).join('');

    const srcBox = $('#ruleSources');
    if (srcBox && typeof RULE_SOURCES !== 'undefined') {
        srcBox.innerHTML = `
            <h3>Источники правил</h3>
            <ul class="rule-sources">
                ${RULE_SOURCES.map(s => `
                    <li>
                        <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>
                        <span>${esc(s.text)}</span>
                    </li>`).join('')}
            </ul>
            ${typeof RULES_CHECKED !== 'undefined' ? `<p class="rule-checked">Основные нормы и сроки сверены с опубликованным текстом правил ${esc(RULES_CHECKED)}. В документ вносятся изменения, а срок его действия ограничен 1 сентября 2027 года: перед выездом проверяйте актуальную редакцию.</p>` : ''}`;
    }
}

// ---------- 4. FAQ ----------
function renderFaq() {
    const box = $('#faqList');
    if (!box) return;
    box.innerHTML = FAQ.map(item => `
        <details>
            <summary>${esc(item.q)}</summary>
            <p>${esc(item.a)}</p>
        </details>`).join('');
}

// ---------- 5. Викторина «Угадай рыбу» (силуэт или фото, 2 уровня сложности) ----------
const quiz = {
    score: 0,
    total: 0,
    current: null,
    answered: false
};

function getQuizSettings() {
    const mode = $('#quizMode')?.value || 'mixed';
    const difficulty = $('#quizDifficulty')?.value === 'hard' ? 'hard' : 'easy';
    return { mode, difficulty };
}

function pickQuizQuestion() {
    const { mode, difficulty } = getQuizSettings();
    const silhouettePool = FISH.filter(f => f.group !== 'protected');
    const photoPool = silhouettePool.filter(f => f.photo && !/^https?:|^\/\//i.test(f.photo));

    let shownMode = mode;
    if (mode === 'mixed') shownMode = Math.random() < 0.5 ? 'photo' : 'silhouette';
    if (shownMode === 'photo' && !photoPool.length) shownMode = 'silhouette';

    const pool = shownMode === 'photo' ? photoPool : silhouettePool;
    const correct = pool[Math.floor(Math.random() * pool.length)];
    const optionCount = difficulty === 'hard' ? 6 : 4;

    // Неверные варианты из остальных видов (для фото — из того же пула).
    const others = pool.filter(f => f.id !== correct.id)
        .sort(() => Math.random() - 0.5)
        .slice(0, optionCount - 1);
    const options = [correct, ...others].sort(() => Math.random() - 0.5);
    quiz.current = { correct, options, mode: shownMode, difficulty };
    quiz.answered = false;
    renderQuiz();
}

function renderQuiz() {
    const box = $('#quizBox');
    if (!box || !quiz.current) return;
    const { correct, options, mode, difficulty } = quiz.current;
    const isPhoto = mode === 'photo' && Boolean(correct.photo);

    const media = isPhoto
        ? `<div class="quiz-fish quiz-fish-photo"><img class="fish-photo quiz-photo" src="${esc(correct.photo)}" alt="Фотография рыбы, которую нужно угадать" data-quiz-photo></div>`
        : `<div class="quiz-fish">${fishSVG(correct)}</div>`;

    const hint = difficulty === 'hard'
        ? '<p class="quiz-hint quiz-hint-hidden"><strong>Подсказка:</strong> скрыта в сложном режиме.</p>'
        : `<p class="quiz-hint"><strong>Подсказка:</strong> ${esc(correct.habitat)}</p>`;

    box.innerHTML = `
        <p class="quiz-mode">Режим: ${isPhoto ? 'фото' : 'силуэт'} · сложность: ${difficulty === 'hard' ? 'сложная' : 'обычная'}</p>
        ${media}
        ${hint}
        <div class="quiz-options">
            ${options.map(o => `<button type="button" class="chip quiz-opt" data-id="${esc(o.id)}">${esc(o.name)}</button>`).join('')}
        </div>
        <p class="quiz-result" id="quizResult" aria-live="polite"></p>
        <p class="quiz-score">Счёт: ${quiz.score} из ${quiz.total}</p>
        <button type="button" class="btn btn-outline quiz-next" id="quizNext" hidden>Дальше</button>`;

    const photo = box.querySelector('[data-quiz-photo]');
    if (photo) {
        photo.addEventListener('error', () => {
            const wrap = photo.closest('.quiz-fish');
            if (wrap) wrap.innerHTML = fishSVG(correct);
        });
    }

    box.querySelectorAll('.quiz-opt').forEach(btn => {
        btn.addEventListener('click', () => answerQuiz(btn, correct));
    });
    $('#quizNext')?.addEventListener('click', pickQuizQuestion);
}

function answerQuiz(btn, correct) {
    if (quiz.answered) return;
    quiz.answered = true;
    quiz.total++;
    const result = $('#quizResult');
    const isRight = btn.dataset.id === correct.id;
    if (isRight) {
        quiz.score++;
        result.textContent = `Верно! Это ${correct.name}. ${correct.facts}`;
        result.className = 'quiz-result ok';
    } else {
        result.textContent = `Не угадали. Это ${correct.name} (${correct.latin}). ${correct.facts}`;
        result.className = 'quiz-result bad';
    }
    document.querySelectorAll('.quiz-opt').forEach(b => {
        b.disabled = true;
        if (b.dataset.id === correct.id) b.classList.add('right');
        else if (b === btn) b.classList.add('wrong');
    });
    const next = $('#quizNext');
    if (next) next.hidden = false;
    const score = document.querySelector('.quiz-score');
    if (score) score.textContent = `Счёт: ${quiz.score} из ${quiz.total}`;
}

// Смена режима или сложности начинает викторину заново.
function resetPhotoQuiz() {
    quiz.score = 0;
    quiz.total = 0;
    quiz.current = null;
    quiz.answered = false;
    pickQuizQuestion();
}

$('#quizMode')?.addEventListener('change', resetPhotoQuiz);
$('#quizDifficulty')?.addEventListener('change', resetPhotoQuiz);
$('#quizReset')?.addEventListener('click', resetPhotoQuiz);

// ---------- 5а. Викторина по правилам ----------
const rulesQuiz = {
    order: [],
    pos: 0,
    score: 0,
    done: 0,
    current: null,
    answered: false
};

function initRulesQuiz() {
    const box = $('#rulesQuizBox');
    if (!box || typeof RULES_QUIZ === 'undefined') return;
    rulesQuiz.order = RULES_QUIZ.map((_, i) => i);
    rulesQuiz.pos = 0;
    rulesQuiz.score = 0;
    rulesQuiz.done = 0;
    rulesQuiz.current = null;
    rulesQuiz.answered = false;
    renderRulesQuizQuestion();
}

function renderRulesQuizQuestion() {
    const box = $('#rulesQuizBox');
    if (!box) return;

    if (rulesQuiz.pos >= rulesQuiz.order.length) {
        const total = rulesQuiz.done;
        const comment = rulesQuiz.score === total
            ? 'Идеально: все ответы верные.'
            : (rulesQuiz.score >= total * 0.7
                ? 'Хороший результат, но стоит перечитать правила.'
                : 'Стоит ещё раз изучить правила и нормы НСО.');
        box.innerHTML = `
            <p class="quiz-result ok">Викторина пройдена: верно ${rulesQuiz.score} из ${total}.</p>
            <p class="quiz-score">${esc(comment)}</p>
            <button type="button" class="btn btn-outline quiz-next" id="rulesQuizRestart">Пройти ещё раз</button>`;
        $('#rulesQuizRestart')?.addEventListener('click', initRulesQuiz);
        return;
    }

    const q = RULES_QUIZ[rulesQuiz.order[rulesQuiz.pos]];
    const options = q.options
        .map((text, i) => ({ text, correct: i === q.answer }))
        .sort(() => Math.random() - 0.5);

    rulesQuiz.current = q;
    rulesQuiz.answered = false;

    box.innerHTML = `
        <p class="quiz-hint"><strong>Вопрос ${rulesQuiz.pos + 1} из ${rulesQuiz.order.length}.</strong> ${esc(q.q)}</p>
        <div class="quiz-options rules-quiz-options">
            ${options.map(o => `<button type="button" class="chip quiz-opt" data-correct="${o.correct}">${esc(o.text)}</button>`).join('')}
        </div>
        <p class="quiz-result" id="rulesQuizResult" aria-live="polite"></p>
        <p class="quiz-score">Верно: ${rulesQuiz.score} из ${rulesQuiz.done}</p>
        <button type="button" class="btn btn-outline quiz-next" id="rulesQuizNext" hidden>Дальше</button>`;

    box.querySelectorAll('.quiz-opt').forEach(btn => {
        btn.addEventListener('click', () => answerRulesQuiz(btn));
    });
    $('#rulesQuizNext')?.addEventListener('click', () => {
        rulesQuiz.pos++;
        renderRulesQuizQuestion();
    });
}

function answerRulesQuiz(btn) {
    if (rulesQuiz.answered) return;
    rulesQuiz.answered = true;

    const q = rulesQuiz.current;
    const isRight = btn.dataset.correct === 'true';
    rulesQuiz.done++;
    if (isRight) rulesQuiz.score++;

    const result = $('#rulesQuizResult');
    if (result) {
        result.textContent = `${isRight ? 'Верно!' : 'Неверно.'} ${q.explain}`;
        result.className = 'quiz-result ' + (isRight ? 'ok' : 'bad');
    }

    document.querySelectorAll('#rulesQuizBox .quiz-opt').forEach(b => {
        b.disabled = true;
        if (b.dataset.correct === 'true') b.classList.add('right');
        else if (b === btn) b.classList.add('wrong');
    });

    const next = $('#rulesQuizNext');
    if (next) next.hidden = false;
    const score = document.querySelector('#rulesQuizBox .quiz-score');
    if (score) score.textContent = `Верно: ${rulesQuiz.score} из ${rulesQuiz.done}`;
}

// ---------- 5б. Калькулятор улова ----------
function initCatchCalculator() {
    const form = $('#calcForm');
    if (!form || typeof CATCH_RULES === 'undefined') return;

    const speciesSel = $('#calcSpecies');
    const waterSel = $('#calcWater');
    const lengthInput = $('#calcLength');
    const weightInput = $('#calcWeight');
    const alreadyInput = $('#calcAlready');
    const result = $('#calcResult');
    if (!speciesSel || !waterSel || !result) return;

    const species = [
        { id: 'sudak', name: 'Судак' },
        { id: 'lesh', name: 'Лещ' },
        { id: 'rak', name: 'Рак' },
        { id: 'other', name: 'Другая рыба' }
    ];

    speciesSel.innerHTML = [
        ...species.map(s => `<option value="${s.id}">${esc(s.name)}</option>`),
        ...CATCH_RULES.banned.map(b => `<option value="${esc(b.id)}">${esc(b.name)} — запрещён</option>`)
    ].join('');

    const parseNum = value => {
        const s = String(value ?? '').replace(',', '.').trim();
        if (!s) return null;
        const n = Number(s);
        return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const fmtNum = n => String(n).replace('.', ',');

    const calcItem = (type, label, text) => `
        <div class="calc-item ${type}">
            <span class="calc-item-label">${esc(label)}</span>
            <p class="calc-msg ${type}">${esc(text)}</p>
        </div>`;

    form.addEventListener('submit', (e) => {
        e.preventDefault();

        const id = speciesSel.value;
        const banned = CATCH_RULES.banned.find(b => b.id === id);
        if (banned) {
            result.className = 'calc-result bad';
            result.innerHTML = calcItem(
                'bad',
                'Запрещённый вид',
                `${banned.name} — ловить нельзя. ${banned.reason}. Пойманную рыбу сразу отпустите.`
            );
            result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            return;
        }

        const water = waterSel.value;
        const lengthRaw = lengthInput.value.trim();
        const weightRaw = weightInput.value.trim();
        const alreadyRaw = alreadyInput.value.trim();
        const length = parseNum(lengthRaw);
        const weight = parseNum(weightRaw);
        const already = parseNum(alreadyRaw) || 0;
        const lengthInvalid = lengthRaw !== '' && length === null;
        const weightInvalid = weightRaw !== '' && weight === null;
        const alreadyInvalid = alreadyRaw !== '' && already === null;

        const messages = [];
        const add = (type, label, text) => messages.push({ type, label, text });

        // 1. Минимальный размер.
        const rule = CATCH_RULES.minSizes[id];
        if (rule && !rule.where.includes(water)) {
            add('info', 'Минимальный размер', `${rule.name}: минимальный размер ${rule.length} см действует ${rule.whereText}. Для выбранного водоёма норма не установлена.`);
        } else if (rule && lengthInvalid) {
            add('bad', 'Минимальный размер', 'Длина указана не числом. Введите длину в сантиметрах, например 34.');
        } else if (rule && length !== null) {
            if (length < rule.length) {
                const release = id === 'rak' ? 'Такого рака нужно сразу отпустить.' : 'Такую рыбу нужно сразу отпустить.';
                add('bad', 'Минимальный размер', `Длина ${fmtNum(length)} см меньше нормы: ${rule.name} — от ${rule.length} см ${rule.whereText}. ${release}`);
            } else {
                add('ok', 'Минимальный размер', `Длина ${fmtNum(length)} см проходит: ${rule.name} — от ${rule.length} см ${rule.whereText}.`);
            }
        } else if (rule) {
            add('info', 'Минимальный размер', `Минимальный размер: ${rule.name} — от ${rule.length} см ${rule.whereText}. Укажите длину, чтобы проверить.`);
        } else if (id === 'other') {
            add('info', 'Минимальный размер', 'Для категории «Другая рыба» отдельная норма в калькуляторе не задана. Проверьте ограничения по конкретному виду в разделе «Правила».');
        }

        // 2. Суточная норма по виду и суммарно.
        if (weightInvalid) {
            add('bad', 'Суточная норма', 'Вес указан не числом. Введите вес в килограммах, например 2,5.');
        } else if (weight !== null) {
            if (id === 'rak') {
                if (weight > CATCH_RULES.daily.rakKg) {
                    add('bad', 'Суточная норма', `Раков за сутки — не более ${CATCH_RULES.daily.rakKg} кг. Улов ${fmtNum(weight)} кг превышает норму.`);
                } else {
                    add('ok', 'Суточная норма', `Раки: ${fmtNum(weight)} кг при суточной норме до ${CATCH_RULES.daily.rakKg} кг.`);
                }
            } else if (weight > CATCH_RULES.daily.fishKg) {
                if (already === 0) {
                    add('warn', 'Суточная норма', `Один экземпляр тяжелее ${CATCH_RULES.daily.fishKg} кг разрешён, но других рыб и раков в этот день брать уже нельзя.`);
                } else {
                    add('bad', 'Суточная норма', `Экземпляр тяжелее ${CATCH_RULES.daily.fishKg} кг допустим только как единственный улов за день, а у вас уже поймано ${fmtNum(already)} кг.`);
                }
            } else if (already + weight > CATCH_RULES.daily.fishKg) {
                add('bad', 'Суточная норма', `Суммарно получится ${fmtNum(already + weight)} кг рыбы при суточной норме ${CATCH_RULES.daily.fishKg} кг. Лов нужно прекратить.`);
            } else {
                add('ok', 'Суточная норма', `По рыбе: ${fmtNum(already + weight)} кг из ${CATCH_RULES.daily.fishKg} кг суточной нормы.`);
            }
        } else {
            add('info', 'Суточная норма', `Суточная норма: все виды рыб суммарно до ${CATCH_RULES.daily.fishKg} кг (или один экземпляр тяжелее ${CATCH_RULES.daily.fishKg} кг), раки до ${CATCH_RULES.daily.rakKg} кг.`);
        }

        if (alreadyInvalid) {
            add('bad', 'Уже поймано сегодня', 'Количество уже пойманной рыбы указано не числом. Введите вес в килограммах, например 1,5.');
        }

        // 3. Общая суммарная норма (рыба и раки вместе).
        const total = already + (weight || 0);
        const singleBigFish = id !== 'rak' && weight !== null && weight > CATCH_RULES.daily.fishKg && already === 0;
        if (!alreadyInvalid && !singleBigFish && total > CATCH_RULES.daily.totalKg) {
            add('bad', 'Суммарная норма', `Суммарная суточная норма — не более ${CATCH_RULES.daily.totalKg} кг на все виды. С учётом уже пойманного (${fmtNum(already)} кг) получается ${fmtNum(total)} кг.`);
        } else if (!alreadyInvalid && weight !== null && id === 'rak' && weight <= CATCH_RULES.daily.rakKg && total <= CATCH_RULES.daily.totalKg) {
            add('ok', 'Суммарная норма', `Суммарно за день: ${fmtNum(total)} кг из ${CATCH_RULES.daily.totalKg} кг.`);
        }

        const hasBad = messages.some(m => m.type === 'bad');
        const hasWarn = messages.some(m => m.type === 'warn');
        const hasOk = messages.some(m => m.type === 'ok');
        result.className = 'calc-result ' + (hasBad ? 'bad' : hasWarn ? 'warn' : hasOk ? 'ok' : 'info');
        result.innerHTML = messages.map(m => calcItem(m.type, m.label, m.text)).join('');
        result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
}

// ---------- 5в. Печатный чек-лист ----------
function renderChecklist() {
    const sheet = $('#checklistSheet');
    if (!sheet || typeof CHECKLIST_DATA === 'undefined' || typeof SEASON_RULES === 'undefined') return;

    const now = new Date();
    const month = now.getMonth();
    const active = SEASON_RULES.filter(r => r.months.includes(month));
    const dateText = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    const d = CHECKLIST_DATA;

    sheet.innerHTML = `
        <div class="checklist-head">
            <div>
                <h3>Чек-лист рыбака · Новосибирская область</h3>
                <p class="checklist-date">На ${esc(dateText)} · ${esc(MONTHS_FULL[month])}</p>
            </div>
            <div class="checklist-brand">🐟 РЫБНЫЙ ГИД</div>
        </div>

        <div class="checklist-active">
            <h4>Действует в этом месяце</h4>
            ${active.length
                ? `<ul>${active.map(r => `<li><strong>${esc(r.title)} (${esc(r.dates)}):</strong> ${esc(r.text)}</li>`).join('')}</ul>`
                : '<p>Сезонных запретов по срокам в этом месяце нет. Проверьте запретные места и нормы ниже.</p>'}
        </div>

        <div class="checklist-grid">
            <div class="checklist-block">
                <h4>Минимальный размер</h4>
                <table class="checklist-table">
                    ${d.sizes.map(s => `<tr><td>${esc(s.name)}</td><td><strong>${esc(s.rule)}</strong></td><td>${esc(s.where)}</td></tr>`).join('')}
                </table>
                <p class="checklist-note">Меньше нормы — сразу отпустить. Длину рыбы измеряют от вершины рыла до основания средних лучей хвостового плавника.</p>
            </div>

            <div class="checklist-block">
                <h4>Суточная норма на человека</h4>
                <ul>${d.daily.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>

            <div class="checklist-block">
                <h4>Запрещённые виды</h4>
                <p class="checklist-banned">${d.banned.map(esc).join(' · ')}</p>
                <p class="checklist-note">Пойманную рыбу из списка сразу отпустите.</p>
            </div>

            <div class="checklist-block">
                <h4>Запретные места</h4>
                <ul>${d.places.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>

            <div class="checklist-block checklist-wide">
                <h4>Снасти</h4>
                <ul>${d.gear.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>

            <div class="checklist-block checklist-wide">
                <h4>Перед выездом отметьте</h4>
                <ul class="checklist-checks">
                    ${d.checks.map(x => `<li><span class="checkbox" aria-hidden="true">☐</span>${esc(x)}</li>`).join('')}
                </ul>
            </div>
        </div>

        <p class="checklist-footer">Источник: приказ Минсельхоза России от 30.10.2020 № 646. Перед выездом проверьте актуальную редакцию правил.</p>`;
}

// ---------- 5г. Памятка по безопасности на льду и воде ----------
function renderSafety() {
    const sheet = $('#safetySheet');
    if (!sheet || typeof SAFETY_MEMO === 'undefined') return;
    const s = SAFETY_MEMO;
    const dateText = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    const list = items => `<ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;

    sheet.innerHTML = `
        <div class="checklist-head">
            <div>
                <h3>Безопасность на льду и воде</h3>
                <p class="checklist-date">Памятка рыбака · ${esc(dateText)}</p>
            </div>
            <div class="checklist-brand">🐟 РЫБНЫЙ ГИД</div>
        </div>

        <div class="safety-grid">
            <div class="checklist-block">
                <h4>Толщина льда: ориентиры, не гарантия</h4>
                <table class="checklist-table safety-ice-table">
                    ${s.iceThickness.map(row => `<tr><td>${esc(row.who)}</td><td><strong>${esc(row.min)}</strong></td><td>${esc(row.note)}</td></tr>`).join('')}
                </table>
                <p class="checklist-note">Толщина льда ориентировочная: прочность зависит от температуры, течения, снега и родников. Перед выходом проверяйте местные предупреждения МЧС.</p>
            </div>

            <div class="checklist-block">
                <h4>Где лёд опаснее всего</h4>
                ${list(s.iceDanger)}
            </div>

            <div class="checklist-block checklist-wide">
                <h4>Правила на льду</h4>
                ${list(s.iceRules)}
            </div>

            <div class="checklist-block">
                <h4>Если провалился под лёд</h4>
                ${list(s.fallThrough)}
            </div>

            <div class="checklist-block">
                <h4>Помощь провалившемуся</h4>
                ${list(s.helpOther)}
            </div>

            <div class="checklist-block checklist-wide">
                <h4>Безопасность на лодке</h4>
                ${list(s.boat)}
            </div>

            <div class="checklist-block checklist-wide">
                <h4>На берегу</h4>
                ${list(s.shore)}
            </div>
        </div>

        <p class="checklist-footer safety-footer"><strong>${esc(s.phone)}</strong></p>`;
}

$('#printChecklist')?.addEventListener('click', () => {
    renderChecklist();
    document.body.classList.remove('printing-safety');
    window.print();
});

$('#printSafety')?.addEventListener('click', () => {
    renderSafety();
    document.body.classList.add('printing-safety');
    window.print();
});

window.addEventListener('afterprint', () => {
    document.body.classList.remove('printing-safety');
});

// ---------- 6. Журнал уловов (localStorage) ----------
const JOURNAL_KEY = 'fishguide_catches_v1';

function loadCatches() {
    try {
        return JSON.parse(localStorage.getItem(JOURNAL_KEY)) || [];
    } catch (e) {
        return [];
    }
}
function saveCatches(list) {
    try {
        localStorage.setItem(JOURNAL_KEY, JSON.stringify(list));
    } catch (e) { /* хранилище недоступно */ }
}

function fillFishSelect() {
    const sel = $('#catchFish');
    if (!sel) return;
    sel.innerHTML = FISH.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('');
}

function formatCatchDate(value) {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return value || '';
    return `${m[3]}.${m[2]}.${m[1]}`;
}

function formatMonthKey(key) {
    const m = String(key || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return key;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    if (Number.isNaN(d.getTime())) return key;
    return d.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
}

function renderJournal() {
    const list = $('#journalList');
    const stats = $('#journalStats');
    if (!list) return;

    const catches = loadCatches();

    if (stats) {
        if (!catches.length) {
            stats.innerHTML = '<p class="journal-empty">Пока нет записей. Добавьте первый улов — здесь появится статистика по видам, месяцам и местам.</p>';
        } else {
            const total = catches.reduce((sum, c) => sum + (+c.count || 0), 0);
            const speciesCount = new Set(catches.map(c => c.fishId)).size;
            const months = new Set(catches.map(c => String(c.date || '').slice(0, 7)).filter(Boolean));
            const places = new Set(catches.map(c => String(c.place || '').trim()).filter(Boolean));

            // Топ видов по числу пойманных рыб.
            const bySpecies = new Map();
            catches.forEach(c => {
                const fish = FISH.find(f => f.id === c.fishId);
                const name = fish ? fish.name : 'Неизвестный вид';
                bySpecies.set(name, (bySpecies.get(name) || 0) + (+c.count || 0));
            });
            const topSpecies = [...bySpecies.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3);

            // Топ мест по числу записей.
            const byPlace = new Map();
            catches.forEach(c => {
                const place = String(c.place || '').trim() || 'Без места';
                byPlace.set(place, (byPlace.get(place) || 0) + 1);
            });
            const topPlaces = [...byPlace.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3);

            stats.innerHTML = `
                <div class="jstat-grid">
                    <div class="jstat"><b>${catches.length}</b><span>записей</span></div>
                    <div class="jstat"><b>${total}</b><span>рыб всего</span></div>
                    <div class="jstat"><b>${speciesCount}</b><span>видов</span></div>
                    <div class="jstat"><b>${months.size}</b><span>месяцев</span></div>
                </div>
                <p class="journal-meta"><strong>Чаще всего:</strong> ${esc(topSpecies.map(([n, v]) => `${n} — ${v} шт.`).join(', ') || 'нет данных')}</p>
                <p class="journal-meta"><strong>Места:</strong> ${esc(topPlaces.map(([n, v]) => `${n} (${v})`).join(', ') || 'нет данных')}</p>
                <p class="journal-meta"><strong>Месяцы:</strong> ${esc([...months].sort().reverse().map(formatMonthKey).join(', ') || 'нет данных')}</p>`;
        }
    }

    list.innerHTML = '';
    catches.slice().reverse().forEach((c, revIndex) => {
        const idx = catches.length - 1 - revIndex;
        const fish = FISH.find(f => f.id === c.fishId);
        const li = document.createElement('li');
        li.className = 'journal-item';

        // Текст вставляем через textContent: это пользовательские данные
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${fish ? fish.name : '?'} × ${c.count}`;
        const meta = document.createElement('small');
        meta.textContent = `${formatCatchDate(c.date)} · ${c.place || 'без места'}${c.note ? ' · ' + c.note : ''}`;
        info.append(title, document.createElement('br'), meta);

        const del = document.createElement('button');
        del.className = 'chip';
        del.type = 'button';
        del.textContent = 'Удалить';
        del.setAttribute('aria-label', `Удалить запись: ${fish ? fish.name : '?'}, ${formatCatchDate(c.date)}`);
        del.addEventListener('click', () => {
            if (!confirm('Точно удалить эту запись?')) return;
            const next = loadCatches();
            next.splice(idx, 1);
            saveCatches(next);
            renderJournal();
        });

        li.append(info, del);
        list.appendChild(li);
    });
}

$('#catchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fishId = $('#catchFish').value;
    const count = Math.max(1, Math.min(99, parseInt($('#catchCount').value, 10) || 1));
    const place = $('#catchPlace').value.trim().slice(0, 60);
    const note = $('#catchNote').value.trim().slice(0, 120);
    const date = $('#catchDate').value || new Date().toISOString().slice(0, 10);

    const list = loadCatches();
    list.push({ fishId, count, place, note, date });
    saveCatches(list);

    e.target.reset();
    $('#catchDate').value = new Date().toISOString().slice(0, 10);
    fillFishSelect();
    renderJournal();
});

// Резервная копия журнала: экспорт и импорт JSON.
function setJournalStatus(text, kind) {
    const el = $('#journalImportStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'journal-import-status' + (kind ? ' ' + kind : '');
}

function exportJournalJson() {
    const payload = {
        app: 'fish-guide',
        version: 1,
        exportedAt: new Date().toISOString(),
        catches: loadCatches()
    };
    const url = URL.createObjectURL(new Blob(
        [JSON.stringify(payload, null, 2)],
        { type: 'application/json;charset=utf-8' }
    ));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'zhurnal_ulovov.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setJournalStatus('Копия журнала сохранена в файл zhurnal_ulovov.json.', 'ok');
}

$('#exportJson')?.addEventListener('click', exportJournalJson);
$('#importJson')?.addEventListener('click', () => $('#importJsonFile')?.click());

$('#importJsonFile')?.addEventListener('change', (e) => {
    const input = e.target;
    const file = input.files && input.files[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
        setJournalStatus('Файл больше 2 МБ — это не похоже на копию журнала.', 'bad');
        input.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
        setJournalStatus('Не удалось прочитать файл.', 'bad');
        input.value = '';
    };
    reader.onload = () => {
        try {
            const data = JSON.parse(String(reader.result));
            const raw = Array.isArray(data)
                ? data
                : (data && Array.isArray(data.catches) ? data.catches : null);
            if (!raw) throw new Error('Неверный формат');

            const existing = loadCatches();
            const keyOf = c => [c.fishId, c.count, c.date, c.place || '', c.note || ''].join('|');
            const seen = new Set(existing.map(keyOf));
            const fishIds = new Set(FISH.map(f => f.id));
            let added = 0;
            let skipped = 0;

            raw.forEach(item => {
                if (!item || typeof item !== 'object') { skipped++; return; }
                const fishId = String(item.fishId || '');
                if (!fishIds.has(fishId)) { skipped++; return; }
                const count = Math.max(1, Math.min(99, parseInt(item.count, 10) || 1));
                const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))
                    ? String(item.date)
                    : new Date().toISOString().slice(0, 10);
                const rec = {
                    fishId,
                    count,
                    date,
                    place: String(item.place || '').trim().slice(0, 60),
                    note: String(item.note || '').trim().slice(0, 120)
                };
                const key = keyOf(rec);
                if (seen.has(key)) { skipped++; return; }
                seen.add(key);
                existing.push(rec);
                added++;
            });

            if (!added) {
                setJournalStatus(`Новых записей нет: пропущено ${skipped} (дубли или неизвестный формат).`, 'info');
            } else {
                saveCatches(existing);
                renderJournal();
                setJournalStatus(
                    `Добавлено записей: ${added}${skipped ? `, пропущено: ${skipped}` : ''}. Всего в журнале: ${existing.length}.`,
                    'ok'
                );
            }
        } catch (err) {
            setJournalStatus('Не удалось прочитать копию. Нужен JSON-файл, сохранённый кнопкой «Сохранить копию (JSON)».', 'bad');
        }
        input.value = '';
    };
    reader.readAsText(file, 'utf-8');
});

// ---------- 7. Навигация и мобильное меню ----------
function closeMenu() {
    const links = $('.nav-links');
    const toggle = $('#menuToggle');
    links?.classList.remove('open');
    toggle?.setAttribute('aria-expanded', 'false');
    toggle?.setAttribute('aria-label', 'Открыть меню');
}

$('#menuToggle')?.addEventListener('click', () => {
    const links = $('.nav-links');
    const toggle = $('#menuToggle');
    if (!links) return;
    const open = links.classList.toggle('open');
    toggle?.setAttribute('aria-expanded', String(open));
    toggle?.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
});
document.querySelectorAll('.nav-links a').forEach(a => {
    a.addEventListener('click', closeMenu);
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
});

// Подсветка текущего раздела в меню
const sectionIds = ['about', 'trip-planner', 'encyclopedia', 'baits', 'calendar', 'rules', 'safety', 'calculator', 'checklist', 'learning', 'journal', 'faq', 'map-section'];
const navLinks = document.querySelectorAll('.nav-links a');
const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + entry.target.id));
    });
}, { rootMargin: '-40% 0px -55% 0px' });
sectionIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) observer.observe(el);
});

// ==========================================
// ЭТАП 1: окно рыбы, сохранение, CSV, тема, появление секций
// ==========================================

// --- Окно рыбы и адреса вида #fish/pike ---
const fishModal = $('#fishModal');

let selectorReturnScroll = null;

function openFish(fish) {
    const idx = FISH.indexOf(fish);
    const prev = FISH[(idx - 1 + FISH.length) % FISH.length];
    const next = FISH[(idx + 1) % FISH.length];
    $('#modalBody').innerHTML = `
        <div class="modal-media">${fishMedia(fish)}</div>
        ${fish.credit ? `<small class="credit">${esc(fish.credit)}</small>` : ''}
        <h2 class="modal-title">${esc(fish.name)} <span class="fish-latin">${esc(fish.latin)}</span></h2>
        ${redBookBadge(fish) ? `<div class="tag-row">${redBookBadge(fish)}</div>` : ''}
        ${redBookNote(fish)}
        <p><strong>Как выглядит:</strong> ${esc(fish.look)}</p>
        <p><strong>Где искать:</strong> ${esc(fish.habitat)}</p>
        <p><strong>Чем ловить:</strong> ${esc(fish.lure)}</p>
        <p class="${fish.group === 'protected' ? 'ban' : ''}"><strong>Сезон:</strong> ${esc(fish.season)}</p>
        <p><strong>Размер:</strong> ${esc(fish.size)}</p>
        <p><strong>Интересно:</strong> ${esc(fish.facts)}</p>
        <p class="extra-note">${esc(DATA_NOTES.main)}</p>
        <div class="fish-nav">
            <button class="btn btn-outline" data-go="${prev.id}">← ${esc(prev.name)}</button>
            <button class="btn btn-outline" data-go="${next.id}">${esc(next.name)} →</button>
        </div>`;
    $('#modalBody').querySelectorAll('img.fish-photo').forEach(img => {
        img.addEventListener('error', () => { img.outerHTML = fishSVG(fish); });
    });
    fishModal.hidden = false;
    document.body.style.overflow = 'hidden';
    $('#modalBack').focus();
}

// Карточка дополнительного вида (база iNaturalist): краткие сведения без выдуманных деталей.
function openExtraFish(fish) {
    const status = getExtraStatusLabel(fish);
    const region = Array.isArray(fish.region) ? fish.region : [];
    const regionText = region.includes('nsk')
        ? 'Подтверждён в Новосибирской области'
        : 'Отмечен в России, для Новосибирской области не подтверждён';

    // Соседи для стрелок: доп. виды текущего региона, иначе все доп. виды.
    const allExtras = ALL_FISH.filter(f => f.sourceType === 'extra');
    const regionExtras = currentRegion === 'nsk'
        ? allExtras.filter(f => (f.region || []).includes('nsk'))
        : allExtras;
    const list = regionExtras.some(f => f.id === fish.id) ? regionExtras : allExtras;
    const idx = list.findIndex(f => f.id === fish.id);
    const prev = list.length > 1 ? list[(idx - 1 + list.length) % list.length] : null;
    const next = list.length > 1 ? list[(idx + 1) % list.length] : null;

    const detailsHtml = fish.hasDetails ? `
        ${redBookNote(fish)}
        <p><strong>Как выглядит:</strong> ${esc(fish.look)}</p>
        <p><strong>Где искать:</strong> ${esc(fish.habitat)}</p>
        <p><strong>Чем ловить:</strong> ${esc(fish.lure)}</p>
        <p class="${fish.ban ? 'ban' : ''}"><strong>Сезон:</strong> ${esc(fish.season)}</p>
        <p><strong>Размер:</strong> ${esc(fish.size)}</p>
        ${fish.ban ? `<p class="ban"><strong>Запрет:</strong> ${esc(fish.ban)}</p>` : ''}` : '';

    $('#modalBody').innerHTML = `
        <div class="modal-media">${extraFishMedia(fish)}</div>
        ${fish.photo ? `<small class="credit">Фото: ${esc(fish.photoCredit)}</small>` : ''}
        <h2 class="modal-title">${esc(fish.name)} <span class="fish-latin">${esc(fish.latin)}</span></h2>
        <div class="tag-row">
            <span class="tag tag-extra">${esc(status)}</span>
            ${redBookBadge(fish)}
        </div>
        ${fish.hasDetails ? '' : redBookNote(fish)}
        ${detailsHtml}
        <p><strong>Семейство:</strong> ${esc(fish.family || 'не указано')}</p>
        <p><strong>Отряд:</strong> ${esc(fish.order || 'не указан')}</p>
        <p><strong>Наблюдений в iNaturalist:</strong> ${Number(fish.obs) || 0}</p>
        <p><strong>Регион:</strong> ${esc(regionText)}</p>
        <p class="fish-source"><a href="${esc(fish.url)}" target="_blank" rel="noopener">Открыть на iNaturalist →</a></p>
        <p class="extra-note">${fish.hasDetails
            ? esc(DATA_NOTES.extraDetails)
            : esc(DATA_NOTES.extraShort)}</p>
        ${prev && next ? `<div class="fish-nav">
            <button class="btn btn-outline" data-go="${esc(prev.id)}">← ${esc(prev.name)}</button>
            <button class="btn btn-outline" data-go="${esc(next.id)}">${esc(next.name)} →</button>
        </div>` : ''}`;

    $('#modalBody').querySelectorAll('img.fish-photo').forEach(img => {
        img.addEventListener('error', () => { img.outerHTML = extraFishSVG(fish); });
    });

    fishModal.hidden = false;
    document.body.style.overflow = 'hidden';
    $('#modalBack').focus();
}

function closeFish() {
    fishModal.hidden = true;
    document.body.style.overflow = '';

    if (selectorReturnScroll !== null) {
        const savedScroll = selectorReturnScroll;
        selectorReturnScroll = null;

        history.replaceState(null, '', '#fish-selector-section');

        requestAnimationFrame(() => {
            window.scrollTo({
                top: savedScroll,
                behavior: 'instant'
            });
        });
    }
}

// Адрес определяет, какая рыба открыта. Закрытие = переход к разделу
function showFromHash() {
    const m = location.hash.match(/^#fish\/([\w-]+)$/);
    if (m) {
        const found = ALL_FISH.find(f => f.id === m[1]);

        if (found && found.sourceType === 'extra') {
            openExtraFish(found);
            return;
        }

        // Подробные виды берём из FISH целиком: openFish ищет соседей через FISH.indexOf
        const mainFish = found && FISH.find(f => f.id === found.id);
        if (mainFish) {
            openFish(mainFish);
            return;
        }
    }

    if (!fishModal.hidden) closeFish();
}
window.addEventListener('hashchange', showFromHash);

$('#fishGrid').addEventListener('click', (e) => {
    // Звёздочка избранного не должна открывать карточку
    const fav = e.target.closest('.fav-btn');
    if (fav) {
        e.stopPropagation();
        toggleFavorite(fav.dataset.favId);
        return;
    }

    // Ссылка на iNaturalist не должна заодно открывать карточку
    if (e.target.closest('a')) return;

    const card = e.target.closest('.fish-card');
    if (card) location.hash = 'fish/' + card.dataset.id;
});
$('#fishGrid').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.closest('a, button')) return;

    const card = e.target.closest('.fish-card');
    if (!card) return;

    e.preventDefault();
    location.hash = 'fish/' + card.dataset.id;
});
$('#modalBack').addEventListener('click', () => { location.hash = 'encyclopedia'; });
fishModal.addEventListener('click', (e) => {
    if (e.target === fishModal) location.hash = 'encyclopedia';
    const go = e.target.closest('[data-go]');
    if (go) location.hash = 'fish/' + go.dataset.go;
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !fishModal.hidden) location.hash = 'encyclopedia';
});

// --- Сохранение фильтра и поиска (пункт 10) ---
const PREFS_KEY = 'fishguide_prefs_v1';

function savePrefs() {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify({
            filter: currentFilter,
            extra: extraStatusFilter,
            search: searchQuery,
            water: waterFilterValue,
            season: seasonFilterValue
        }));
    } catch (e) { /* хранилище недоступно */ }
}

function restorePrefs() {
    try {
        const p = JSON.parse(localStorage.getItem(PREFS_KEY));
        if (!p) return;

        const extraAllowed = ['all', 'confirmed', 'rare', 'introduced', 'uncertain'];
        const waterAllowed = ['', 'Река', 'Озеро', 'Водохранилище'];
        const seasonAllowed = ['', 'winter', 'spring', 'summer', 'autumn'];

        currentFilter = p.filter || 'all';
        extraStatusFilter = extraAllowed.includes(p.extra) ? p.extra : 'all';
        searchQuery = p.search || '';
        waterFilterValue = waterAllowed.includes(p.water) ? p.water : '';
        seasonFilterValue = seasonAllowed.includes(p.season) ? p.season : '';

        $('#fishSearch').value = searchQuery;
        const waterSelect = $('#waterFilter');
        if (waterSelect) waterSelect.value = waterFilterValue;
        const seasonSelect = $('#seasonFilter');
        if (seasonSelect) seasonSelect.value = seasonFilterValue;

        document.querySelectorAll('#filters .chip')
            .forEach(c => c.classList.toggle('active', c.dataset.filter === currentFilter));
        document.querySelectorAll('#extraFilters .chip')
            .forEach(c => c.classList.toggle('active', c.dataset.status === extraStatusFilter));
    } catch (e) { /* испорченные данные — просто игнорируем */ }
}

$('#filters').addEventListener('click', () => setTimeout(savePrefs, 0));
$('#extraFilters')?.addEventListener('click', () => setTimeout(savePrefs, 0));
$('#fishSearch').addEventListener('input', savePrefs);

// --- Экспорт журнала в CSV (пункт 9) ---
function exportCsv() {
    const rows = [['Дата', 'Рыба', 'Количество', 'Место', 'Заметка']];
    loadCatches().forEach(c => {
        const f = FISH.find(x => x.id === c.fishId);
        rows.push([c.date, f ? f.name : '', c.count, c.place || '', c.note || '']);
    });
    // Разделитель «;» и BOM нужны, чтобы Excel правильно открыл русский текст
    const csv = '\uFEFF' + rows
        .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'))
        .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'zhurnal_ulovov.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('#exportCsv').addEventListener('click', exportCsv);

// --- Тема день/ночь (пункт 4) ---
const THEME_KEY = 'fishguide_theme';

function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    $('#themeToggle').textContent = t === 'light' ? '🌙' : '☀️';
}

applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
$('#themeToggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
});

// --- Появление секций при прокрутке (пункт 1) ---
const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            revealObserver.unobserve(entry.target);
        }
    });
}, { threshold: 0.01 });

document.querySelectorAll('section').forEach(sec => {
    sec.classList.add('reveal');
    revealObserver.observe(sec);
});

// ==========================================
// УМНЫЙ ПОДБОР РЫБЫ
// ==========================================

function initFishSelector() {
    const waterSelect = $('#selectorWater');
    const seasonSelect = $('#selectorSeason');
    const fishingSelect = $('#selectorFishing');
    const searchButton = $('#selectorSearch');
    const resetButton = $('#selectorReset');
    const results = $('#selectorResults');

    if (!waterSelect || !seasonSelect || !fishingSelect ||
        !searchButton || !resetButton || !results) return;

    const SEASONS = {
        'Весна': [2, 3, 4],
        'Лето': [5, 6, 7],
        'Осень': [8, 9, 10],
        'Зима': [11, 0, 1]
    };

    function getActivity(fish, season) {
        const months = season ? SEASONS[season] : fish.activity.map((_, i) => i);

        const values = months.map(i => fish.activity[i]);
        return values.reduce((sum, value) => sum + value, 0) / values.length;
    }

    function getActivityLabel(score) {
        if (score >= 2.5) return 'Высокая активность';
        if (score >= 1.5) return 'Средняя активность';
        if (score > 0) return 'Низкая активность';
        return 'Очень низкая активность';
    }

    const WATER_FORMS = {
        'Река': 'реки',
        'Озеро': 'озера',
        'Водохранилище': 'водохранилища'
    };

    const METHOD_FORMS = {
        'Поплавочная': 'поплавочной',
        'Спиннинг': 'спиннинговой',
        'Донная': 'донной',
        'Зимняя': 'зимней'
    };

    const SEASON_FORMS = {
        'Весна': 'весной',
        'Лето': 'летом',
        'Осень': 'осенью',
        'Зима': 'зимой'
    };

    function getActivityWord(score) {
        if (score >= 2.5) return 'высокая';
        if (score >= 1.5) return 'средняя';
        if (score > 0) return 'низкая';
        return 'очень низкая';
    }

    function getBestMonths(fish) {
        return fish.activity
            .map((value, index) => ({ value, index }))
            .filter(item => item.value === 3)
            .map(item => MONTHS[item.index]);
    }

    function getReason(fish, score, water, method, season) {
        const parts = [];

        if (water && method) {
            parts.push(`Подходит для ${WATER_FORMS[water] || water} и ${METHOD_FORMS[method] || method} ловли`);
        } else if (water) {
            parts.push(`Подходит для ${WATER_FORMS[water] || water}`);
        } else if (method) {
            parts.push(`Подходит для ${METHOD_FORMS[method] || method} ловли`);
        }

        if (season) {
            parts.push(`${SEASON_FORMS[season] || season} активность ${getActivityWord(score)}`);
        } else {
            const months = getBestMonths(fish);

            if (months.length) {
                const shown = months.slice(0, 4).join(', ');
                parts.push(`лучшие месяцы: ${shown}${months.length > 4 ? ' и др.' : ''}`);
            }
        }

        if (!parts.length) return '';

        const text = parts.join('; ');
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    searchButton.addEventListener('click', () => {
        const water = waterSelect.value;
        const season = seasonSelect.value;
        const method = fishingSelect.value;

        const matches = FISH
            .filter(fish => fish.group !== 'protected')
            .filter(fish => !water || fish.water?.includes(water))
            .filter(fish => !method || fish.methods?.includes(method))
            .map(fish => ({
                fish,
                score: getActivity(fish, season)
            }))
            .filter(item => item.score > 0)
            .sort((a, b) => b.score - a.score);

        // Доп. виды НСО без редких: активности по месяцам для них нет,
        // поэтому показываем отдельным списком без оценки.
        const extras = ALL_FISH.filter(fish =>
            fish.sourceType === 'extra' &&
            (fish.region || []).includes('nsk') &&
            fish.status !== 'rare'
        );

        if (!matches.length && !extras.length) {
            results.innerHTML = '<p>По этим условиям подходящих видов не найдено. Попробуй изменить фильтры.</p>';
            return;
        }

        const mainHtml = matches.length ? `
            <h3>Подходящие виды: ${matches.length}</h3>
            <div class="selector-results-grid">
                ${matches.map(({ fish, score }) => {
                    const reason = getReason(fish, score, water, method, season);
                    return `
                    <button class="selector-result-card" type="button"
                        data-fish-id="${esc(fish.id)}">
                        <strong>${esc(fish.name)}</strong>
                        <span>${getActivityLabel(score)}</span>
                        ${reason ? `<span class="selector-result-reason">${esc(reason)}</span>` : ''}
                    </button>
                `;
                }).join('')}
            </div>` : '<p>По выбранным условиям среди подробных видов совпадений нет.</p>';

        const extrasHtml = extras.length ? `
            <h3>Дополнительные виды Новосибирской области: ${extras.length}</h3>
            <p class="selector-extras-note">Для них пока нет оценки активности по сезонам и привязки к условиям ловли, поэтому они показаны отдельным списком.</p>
            <div class="selector-results-grid">
                ${extras.map(fish => `
                    <button class="selector-result-card" type="button"
                        data-fish-id="${esc(fish.id)}">
                        <strong>${esc(fish.name)}</strong>
                        <span>${esc(getExtraStatusLabel(fish))}</span>
                        ${fish.family ? `<span class="selector-result-reason">${esc(fish.family)}</span>` : ''}
                    </button>
                `).join('')}
            </div>` : '';

        results.innerHTML = mainHtml + extrasHtml + `
            <p class="selector-warning">
                Активность указана ориентировочно и не подтверждает разрешение на вылов.
                Перед рыбалкой проверь действующие правила, сезонные ограничения и минимальный размер.
            </p>
        `;
    });

    resetButton.addEventListener('click', () => {
        waterSelect.value = '';
        seasonSelect.value = '';
        fishingSelect.value = '';

        results.innerHTML = '<p>Выбери условия и нажми «Подобрать рыбу».</p>';
    });

    results.addEventListener('click', event => {
        const card = event.target.closest('[data-fish-id]');
        if (!card) return;

        const fish = ALL_FISH.find(item => item.id === card.dataset.fishId);
        if (!fish) return;

        selectorReturnScroll = window.scrollY;
        location.hash = 'fish/' + fish.id;
    });
}

// ---------- Каталог наживок и прикормок ----------
let baitKind = 'all';
const BAIT_KIND_CLASS = {
    'Наживка': 'bait-nazhivka',
    'Прикормка': 'bait-prikormka',
    'Приманка': 'bait-primanka'
};

function renderBaits() {
    const grid = $('#baitsGrid');
    if (!grid || typeof BAITS === 'undefined') return;
    const list = BAITS.filter(b => baitKind === 'all' || b.kind === baitKind);
    grid.innerHTML = list.map(b => `
        <article class="glass-card bait-card">
            <div class="bait-head">
                <h3>${esc(b.name)}</h3>
                <span class="tag bait-tag ${BAIT_KIND_CLASS[b.kind] || ''}">${esc(b.kind)}</span>
            </div>
            <p><strong>Для кого:</strong> ${esc((b.target || []).join(', '))}</p>
            <p><strong>Когда:</strong> ${esc(b.season)}</p>
            <details class="bait-more">
                <summary>Подробнее</summary>
                <p>${esc(b.text)}</p>
                <p class="bait-tip"><strong>Совет:</strong> ${esc(b.tip)}</p>
            </details>
        </article>`).join('');
    const empty = $('#baitsEmpty');
    if (empty) empty.hidden = list.length > 0;
}

$('#baitFilters')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    document.querySelectorAll('#baitFilters .chip')
        .forEach(c => c.classList.toggle('active', c === btn));
    baitKind = btn.dataset.kind || 'all';
    renderBaits();
});

// ---------- Второстепенные разделы в одном блоке «Ещё» ----------
const MORE_SECTION_IDS = [
    'trip-planner', 'compare', 'safety', 'learning',
    'journal', 'checklist', 'faq', 'fish-selector-section',
    'baits', 'ruleSources'
];

function initMoreSections() {
    const details = $('#moreSections');
    const body = $('#moreSectionsBody');
    if (!details || !body) return;

    MORE_SECTION_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) body.appendChild(el);
    });

    // «О проекте» поднимается в самый верх, перед справочником.
    const about = document.getElementById('about');
    const encyclopedia = document.getElementById('encyclopedia');
    if (about && encyclopedia) encyclopedia.before(about);

    const openIfHashInside = () => {
        const hash = decodeURIComponent(location.hash || '');
        if (!hash.startsWith('#')) return;
        const target = document.getElementById(hash.slice(1));
        if (target && body.contains(target)) details.open = true;
    };

    document.addEventListener('click', e => {
        const link = e.target.closest('a[href^="#"]');
        if (!link) return;
        const id = decodeURIComponent(link.getAttribute('href').slice(1));
        const target = document.getElementById(id);
        if (target && body.contains(target)) details.open = true;
    });
    window.addEventListener('hashchange', openIfHashInside);

    let wasMobileMore = isMobileViewport();
    window.addEventListener('resize', () => {
        const nowMobile = isMobileViewport();
        if (nowMobile !== wasMobileMore) {
            wasMobileMore = nowMobile;
            details.open = !nowMobile;
            if (nowMobile) openIfHashInside();
        }
    });

    details.open = !isMobileViewport();
    openIfHashInside();
}

// ---------- Старт ----------
loadFavorites();
restorePrefs();
initMoreSections();
applyFishView();
renderFish();
updateFavUI();
renderCalendar();
renderRules();
renderFaq();
renderChecklist();
renderSafety();
renderBaits();
initRulesQuiz();
initCatchCalculator();
fillFishSelect();
pickQuizQuestion();
renderJournal();
initFishSelector();
$('#catchDate') && ($('#catchDate').value = new Date().toISOString().slice(0, 10));

// ==========================================
// ЭТАП 2: плавающие рыбы, сейчас клюёт, поиск по сайту, сравнение
// ==========================================

// --- Плавающие рыбы в шапке (пункт 2) ---
function initHeroFish() {
    const box = $('#heroFish');
    if (!box) return;
    box.innerHTML = FISH.filter(f => f.group !== 'protected').slice(0, 8)
        .map((f, i) => `
            <div class="swim" style="top:${8 + i * 11}%; animation-duration:${18 + i * 3}s; animation-delay:-${i * 4}s">
                ${fishSVG(f)}
            </div>`).join('');
}

// --- Что ловить сейчас и действующие запреты (пункт 7) ---
function pluralDays(n) {
    const abs = Math.abs(Math.round(n));
    const tail10 = abs % 10;
    const tail100 = abs % 100;
    let word = 'дней';
    if (tail10 === 1 && tail100 !== 11) word = 'день';
    else if (tail10 >= 2 && tail10 <= 4 && (tail100 < 12 || tail100 > 14)) word = 'дня';
    return `${abs} ${word}`;
}

// Период действия правила в текущем цикле: start — начало, end — конец.
function getRulePeriod(rule, now) {
    if (!Array.isArray(rule.start) || !Array.isArray(rule.end)) return null;
    const [sm, sd] = rule.start;
    const [em, ed] = rule.end;
    const y = now.getFullYear();
    const dayStart = (year, month, day) => new Date(year, month, day, 0, 0, 0, 0);
    const dayEnd = (year, month, day) => new Date(year, month, day, 23, 59, 59, 999);
    const wraps = (sm * 100 + sd) > (em * 100 + ed);
    let start;
    let end;

    if (!wraps) {
        start = dayStart(y, sm, sd);
        end = dayEnd(y, em, ed);
        if (now > end) {
            start = dayStart(y + 1, sm, sd);
            end = dayEnd(y + 1, em, ed);
        }
    } else {
        start = dayStart(y, sm, sd);
        end = dayEnd(y + 1, em, ed);
        if (now <= dayEnd(y, em, ed)) {
            start = dayStart(y - 1, sm, sd);
            end = dayEnd(y, em, ed);
        }
    }
    return { start, end };
}

function formatShortDate(d) {
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function renderNowStrip() {
    const box = $('#nowStrip');
    if (!box) return;
    const now = new Date();
    const m = now.getMonth();
    const best = FISH.filter(f => f.activity[m] === 3).map(f => f.name);
    const off = FISH.filter(f => f.activity[m] === 0).map(f => f.name);

    const dayMs = 86400000;
    const periods = (typeof SEASON_RULES !== 'undefined' ? SEASON_RULES : [])
        .map(rule => ({ rule, period: getRulePeriod(rule, now) }))
        .filter(item => item.period);

    const active = periods
        .filter(({ period }) => now >= period.start && now <= period.end)
        .map(({ rule, period }) => ({
            rule,
            period,
            daysLeft: Math.max(0, Math.ceil((period.end - now) / dayMs))
        }));

    const upcoming = periods
        .filter(({ period }) => now < period.start)
        .sort((a, b) => a.period.start - b.period.start)[0];

    const activeHtml = active.length
        ? active.map(item => `<b>${esc(item.rule.title)}</b> (${esc(item.rule.dates)}): ${item.daysLeft <= 1 ? 'последний день' : `осталось ${pluralDays(item.daysLeft)}`}, до ${esc(formatShortDate(item.period.end))}`).join('; ')
        : 'сезонных запретов по срокам нет';

    const upcomingHtml = upcoming
        ? `${esc(upcoming.rule.title)} — с ${esc(formatShortDate(upcoming.period.start))}, через ${pluralDays(Math.max(0, Math.ceil((upcoming.period.start - now) / dayMs)))}`
        : 'нет';

    box.innerHTML = `
        <span>📅 Сейчас: <b>${MONTHS_FULL[m]}</b></span>
        <span class="now-ban${active.length ? ' active' : ''}">⛔ ${active.length ? 'Действует запрет' : 'Запреты'}: ${activeHtml}</span>
        <span>📌 Ближайший запрет: ${upcomingHtml}</span>
        <span>🎣 Лучший клёв: <b>${best.length ? esc(best.join(', ')) : 'нет'}</b></span>
        <span>Не ловится: ${off.length ? esc(off.join(', ')) : 'нет'}</span>`;
}

// --- Поиск по всему сайту (пункт 8) ---
const SEARCH_INDEX = [
    ...FISH.map(f => ({ title: f.name, text: f.look, go: 'fish/' + f.id })),
    ...ALL_FISH.filter(f => f.sourceType === 'extra').map(f => ({
        title: f.name,
        text: [f.latin, f.family, f.look, f.habitat, f.lure].filter(Boolean).join(', '),
        go: 'fish/' + f.id
    })),
    ...(typeof BAITS !== 'undefined' ? BAITS.map(b => ({
        title: b.name,
        text: `${b.kind}: ${b.target.join(', ')}. ${b.text} ${b.tip || ''}`,
        go: 'baits'
    })) : []),
    {
        title: 'Наживки и прикормки',
        text: 'Каталог наживок, прикормок и искусственных приманок: мотыль, опарыш, червь, каши, жмых, блёсны, воблеры, силикон и мормышки.',
        go: 'baits'
    },
    {
        title: 'Безопасность на льду и воде',
        text: 'Толщина льда, опасные места, правила на льду, помощь провалившемуся, безопасность на лодке и на берегу, телефон 112.',
        go: 'safety'
    },
    ...RULES.map(r => ({ title: r.title, text: r.text, go: 'rules' })),
    ...FAQ.map(q => ({ title: q.q, text: q.a, go: 'faq' }))
];

function runGlobalSearch() {
    const q = $('#gSearch').value.trim().toLowerCase();
    const box = $('#gResults');
    if (!q) { box.hidden = true; return; }
    const hits = SEARCH_INDEX
        .filter(i => searchMatches(i.title + ' ' + i.text, q))
        .slice(0, 8);
    box.innerHTML = hits.length
        ? hits.map(i => `<a href="#${i.go}"><b>${esc(i.title)}</b><small>${esc(i.text.slice(0, 90))}</small></a>`).join('')
        : '<a><small>Ничего не найдено</small></a>';
    box.hidden = false;
}
$('#gSearch')?.addEventListener('input', runGlobalSearch);
$('#gResults')?.addEventListener('click', (e) => {
    if (e.target.closest('a')) $('#gResults').hidden = true;
});

// --- Сравнение двух рыб (пункт 6) ---
const COMPARE_ROWS = [
    ['Тип карточки', f => f.sourceType === 'extra' ? 'Дополнительный вид' : 'Подробный вид'],
    ['Группа или статус', f => f.sourceType === 'extra'
        ? getExtraStatusLabel(f)
        : (GROUP_LABELS[f.group] || '')],
    ['Латинское название', f => f.latin],
    ['Красная книга НСО', f => {
        const info = getRedBookInfo(f);
        return info ? `да, категория ${info.category} (${info.categoryText})` : 'нет';
    }],
    ['Семейство', f => f.family],
    ['Отряд', f => f.order],
    ['Как выглядит', f => f.look],
    ['Где искать', f => f.habitat],
    ['Чем ловить', f => f.lure],
    ['Сезон', f => f.season],
    ['Размер', f => f.size]
];

function fillCompare() {
    const mainOpts = FISH
        .map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`)
        .join('');
    const extraOpts = ALL_FISH
        .filter(f => f.sourceType === 'extra')
        .map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`)
        .join('');
    const opts = `
        <optgroup label="Подробные виды">${mainOpts}</optgroup>
        <optgroup label="Дополнительные виды">${extraOpts}</optgroup>`;

    $('#cmpA').innerHTML = opts;
    $('#cmpB').innerHTML = opts;
    $('#cmpB').selectedIndex = 1;
    renderCompare();
}

function renderCompare() {
    const a = ALL_FISH.find(f => f.id === $('#cmpA').value);
    const b = ALL_FISH.find(f => f.id === $('#cmpB').value);
    if (!a || !b) return;
    $('#compareTable').innerHTML = `
        <thead><tr><th></th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr></thead>
        <tbody>${COMPARE_ROWS.map(([label, get]) =>
            `<tr><th>${esc(label)}</th><td>${esc(get(a) || 'нет данных')}</td><td>${esc(get(b) || 'нет данных')}</td></tr>`
        ).join('')}</tbody>`;
}
$('#cmpA').addEventListener('change', renderCompare);
$('#cmpB').addEventListener('change', renderCompare);

// --- PWA: кнопка установки и подсказка Android/iPhone ---
// --- Старт этапа 2 ---
initHeroFish();
renderNowStrip();
fillCompare();
showFromHash();

// --- PWA: service worker для офлайн-работы ---
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => { /* офлайн-режим недоступен */ });
    });
}
