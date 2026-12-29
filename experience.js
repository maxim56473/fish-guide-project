// Общие элементы навигации, план поездки и показ проекта.
(() => {
    const find = id => document.getElementById(id);
    const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dateInput = find('tripDate');
    const fishInput = find('tripFish');
    if (dateInput) dateInput.value = localDate(new Date());
    if (fishInput) {
        ALL_FISH.filter(f => f.sourceType === 'main').forEach(f => {
            const option = document.createElement('option');
            option.value = f.id;
            option.textContent = f.name;
            fishInput.append(option);
        });
    }

    function inPeriod(rule, date) {
        const day = (date.getMonth() + 1) * 100 + date.getDate();
        const start = (rule.start[0] + 1) * 100 + rule.start[1];
        const end = (rule.end[0] + 1) * 100 + rule.end[1];
        return start <= end ? day >= start && day <= end : day >= start || day <= end;
    }

    find('tripForm')?.addEventListener('submit', event => {
        event.preventDefault();
        const date = new Date(`${dateInput.value}T12:00:00`);
        const result = find('tripResult');
        if (Number.isNaN(date.getTime())) return;
        const water = find('tripWater').value;
        const fish = ALL_FISH.find(f => f.id === fishInput.value);
        if (!fish) return;
        const relevant = SEASON_RULES.filter(r => {
            if (r.id === 'winter-pits' || r.id === 'ob-sites') return true;
            if (r.id === 'ob-spawn') return water === 'ob' || water === 'other';
            if (r.id === 'reservoir-spawn') return water === 'reservoir' || water === 'other';
            if (r.id === 'drainless-spawn') return water === 'lake' || water === 'other';
            return true;
        });
        const active = relevant.filter(r => r.start && r.end && inPeriod(r, date));
        const protectedFish = fish.group === 'protected' || Boolean(getRedBookInfo(fish));
        const sizeRule = CATCH_RULES.minSizes[fish.id];
        const ruleWater = water === 'lake' ? 'other' : water;
        const sizeText = sizeRule && sizeRule.where.includes(ruleWater)
            ? `Минимальный размер: ${sizeRule.length} см ${sizeRule.whereText}.`
            : 'Для выбранного сочетания вида и водоёма размер в калькуляторе не указан. Проверьте правила.';
        result.innerHTML = `
            <h3>План на ${esc(date.toLocaleDateString('ru-RU'))}: ${esc(fish.name)}</h3>
            ${protectedFish ? '<p class="plan-warning">Вид охраняется. Ловить и оставлять его нельзя.</p>' : ''}
            <h4>Возможные ограничения</h4>
            ${active.length ? `<ul>${active.map(r => `<li><strong>${esc(r.title)}</strong>: ${esc(r.dates)}. ${esc(r.text)}</li>`).join('')}</ul>` : '<p>В имеющемся календаре нет совпадений по датам. Это не подтверждение разрешения на лов.</p>'}
            <p class="plan-warning">Запреты могут иметь исключения для снастей и участков. Проверяйте точный участок и действующие правила перед выездом.</p>
            <h4>Размер и снасти</h4><p>${esc(sizeText)}</p><p>${esc(fish.lure || 'Снасти уточняйте для выбранного водоёма.')}</p>
            <h4>Перед выездом</h4><p>Проверьте погоду, связь и снаряжение. <a href="#safety">Памятка безопасности</a> · <a href="#checklist">Чек-лист</a> · <a href="#rules">Источники правил</a></p>`;
    });

    function setView(list) {
        find('fishGrid')?.classList.toggle('fish-list-view', list);
        for (const [id, selected] of [['viewGrid', !list], ['viewList', list]]) {
            const button = find(id);
            button?.classList.toggle('active', selected);
            button?.setAttribute('aria-pressed', String(selected));
        }
    }
    find('viewGrid')?.addEventListener('click', () => setView(false));
    find('viewList')?.addEventListener('click', () => setView(true));

    // Викторины остаются отдельными блоками для совместимости с их логикой.
    const learning = find('learning');
    if (learning) {
        learning.append(find('quiz'), find('rules-quiz'));
    }
    function learningMode(rules) {
        find('quiz').hidden = rules;
        find('rules-quiz').hidden = !rules;
        for (const [id, selected] of [['learnFish', !rules], ['learnRules', rules]]) {
            find(id).classList.toggle('active', selected);
            find(id).setAttribute('aria-pressed', String(selected));
        }
    }
    find('learnFish')?.addEventListener('click', () => learningMode(false));
    find('learnRules')?.addEventListener('click', () => learningMode(true));
    learningMode(false);

    const steps = [
        ['#top', 'Главная', 'Справочник помогает подготовиться к рыбалке в Новосибирской области.'],
        ['#encyclopedia', 'Виды рыб', 'Покажите поиск, фильтры и карточку рыбы.'],
        ['#trip-planner', 'Подготовка', 'Выберите дату и водоём, чтобы увидеть план.'],
        ['#rules', 'Правила', 'Откройте источники и проверьте ограничения.'],
        ['#learning', 'Обучение', 'Здесь две викторины для проверки знаний.'],
        ['#journal', 'Журнал', 'Записи и статистика сохраняются в браузере.'],
        ['#map-section', 'Карта', 'Стандартные точки ориентировочные. Можно добавить свои.']
    ];
    const panel = document.createElement('aside');
    panel.className = 'presentation-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Показ проекта');
    document.body.append(panel);
    let step = 0;
    function showStep() {
        const [target, title, text] = steps[step];
        panel.innerHTML = `<small>Показ проекта · ${step + 1} из ${steps.length}</small><strong>${title}</strong><p>${text}</p><div><button type="button" data-prev ${step === 0 ? 'disabled' : ''}>Назад</button><button type="button" data-next>${step === steps.length - 1 ? 'Завершить' : 'Далее'}</button><button type="button" data-close>Закрыть</button></div>`;
        document.querySelector(target)?.scrollIntoView({ block: 'start' });
        panel.querySelector('[data-next]').focus({ preventScroll: true });
    }
    function close() { panel.hidden = true; find('startPresentation')?.focus({ preventScroll: true }); }
    find('startPresentation')?.addEventListener('click', () => { step = 0; panel.hidden = false; showStep(); });
    panel.addEventListener('click', event => {
        if (event.target.closest('[data-close]')) return close();
        if (event.target.closest('[data-prev]') && step > 0) { step--; showStep(); }
        if (event.target.closest('[data-next]')) {
            if (step === steps.length - 1) return close();
            step++; showStep();
        }
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) close(); });
})();
