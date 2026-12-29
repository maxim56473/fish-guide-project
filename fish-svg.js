// ==========================================
// СИЛУЭТЫ РЫБ (SVG, рисуются кодом)
// Когда появятся настоящие фото, замените
// функцию fishSVG на вывод <img> с фото.
// ==========================================

// Параметры формы для каждого типа силуэта
const SHAPES = {
    pike:      { len: 100, h: 14, mouth: 'beak',  dorsal: 'back',  tail: 'fork' },
    perch:     { len: 80,  h: 22, mouth: 'small', dorsal: 'high',  tail: 'fork', stripes: true },
    zander:    { len: 92,  h: 16, mouth: 'big',   dorsal: 'double', tail: 'fork' },
    burbot:    { len: 96,  h: 12, mouth: 'whisker', dorsal: 'long', tail: 'round' },
    ruff:      { len: 60,  h: 20, mouth: 'small', dorsal: 'spiky', tail: 'round' },
    roach:     { len: 82,  h: 20, mouth: 'small', dorsal: 'high',  tail: 'fork' },
    bream:     { len: 90,  h: 28, mouth: 'tube',  dorsal: 'long',  tail: 'fork' },
    ide:       { len: 84,  h: 22, mouth: 'small', dorsal: 'high',  tail: 'fork' },
    crucian:   { len: 80,  h: 26, mouth: 'small', dorsal: 'long',  tail: 'fork' },
    carp:      { len: 96,  h: 26, mouth: 'whisker4', dorsal: 'long', tail: 'fork' },
    asp:       { len: 92,  h: 16, mouth: 'jaw',   dorsal: 'back',  tail: 'fork' },
    rotan:     { len: 70,  h: 20, mouth: 'wide',  dorsal: 'back',  tail: 'round' },
    sturgeon:  { len: 110, h: 14, mouth: 'snout',  dorsal: 'scutes', tail: 'shark' },
    whitefish: { len: 96,  h: 18, mouth: 'big',   dorsal: 'high',  tail: 'fork' },
    salmon:    { len: 100, h: 20, mouth: 'big',   dorsal: 'high',  tail: 'fork', spots: true }
};

function fishSVG(fish) {
    const s = SHAPES[fish.shape] || SHAPES.roach;
    const color = fish.color;
    const cx = 60, cy = 45;
    const x0 = cx - s.len / 2;   // нос
    const x1 = cx + s.len / 2;   // начало хвоста
    const hb = s.h / 2;

    // Тело — эллипс с заострённым носом
    const body = `M${x0} ${cy} C${x0 + s.len * 0.25} ${cy - hb * 1.6}, ${x0 + s.len * 0.7} ${cy - hb * 1.4}, ${x1} ${cy} C${x0 + s.len * 0.7} ${cy + hb * 1.4}, ${x0 + s.len * 0.25} ${cy + hb * 1.6}, ${x0} ${cy} Z`;

    // Хвост
    let tail = '';
    if (s.tail === 'fork') {
        tail = `<path d="M${x1 - 2} ${cy} L${x1 + 18} ${cy - 16} L${x1 + 12} ${cy} L${x1 + 18} ${cy + 16} Z" fill="${color}"/>`;
    } else if (s.tail === 'shark') {
        tail = `<path d="M${x1 - 2} ${cy} L${x1 + 20} ${cy - 20} L${x1 + 14} ${cy} L${x1 + 16} ${cy + 8} Z" fill="${color}"/>`;
    } else {
        tail = `<path d="M${x1 - 2} ${cy} Q${x1 + 14} ${cy - 14} ${x1 + 16} ${cy} Q${x1 + 14} ${cy + 14} ${x1 - 2} ${cy} Z" fill="${color}"/>`;
    }

    // Спинной плавник
    let dorsal = '';
    const dx = x0 + s.len * 0.45;
    if (s.dorsal === 'back') {
        dorsal = `<path d="M${dx + 12} ${cy - hb * 1.2} L${dx + 26} ${cy - hb * 2.4} L${dx + 26} ${cy - hb * 0.8} Z" fill="${color}" opacity="0.85"/>`;
    } else if (s.dorsal === 'high') {
        dorsal = `<path d="M${dx - 4} ${cy - hb * 1.3} L${dx + 6} ${cy - hb * 2.6} L${dx + 20} ${cy - hb * 1.2} Z" fill="${color}" opacity="0.85"/>`;
    } else if (s.dorsal === 'long') {
        dorsal = `<path d="M${dx - 10} ${cy - hb * 1.2} Q${dx + 10} ${cy - hb * 2.4} ${dx + 30} ${cy - hb * 1.2} Z" fill="${color}" opacity="0.85"/>`;
    } else if (s.dorsal === 'double') {
        dorsal = `<path d="M${dx - 4} ${cy - hb * 1.2} L${dx + 4} ${cy - hb * 2.4} L${dx + 14} ${cy - hb * 1.2} Z" fill="${color}" opacity="0.85"/>
                  <path d="M${dx + 16} ${cy - hb * 1.2} L${dx + 26} ${cy - hb * 2.2} L${dx + 34} ${cy - hb * 1.2} Z" fill="${color}" opacity="0.85"/>`;
    } else if (s.dorsal === 'spiky') {
        dorsal = Array.from({ length: 5 }, (_, i) =>
            `<path d="M${dx + i * 5} ${cy - hb * 1.2} L${dx + i * 5 + 2} ${cy - hb * 2.4} L${dx + i * 5 + 4} ${cy - hb * 1.2} Z" fill="${color}"/>`
        ).join('');
    } else if (s.dorsal === 'scutes') {
        dorsal = Array.from({ length: 6 }, (_, i) =>
            `<circle cx="${x0 + 12 + i * 12}" cy="${cy - hb * 1.1}" r="2" fill="#dfe6ec"/>`
        ).join('');
    }

    // Рот
    let mouth = '';
    if (s.mouth === 'beak') {
        mouth = `<path d="M${x0} ${cy} L${x0 - 8} ${cy - 2} L${x0} ${cy + 3}" fill="${color}"/>`;
    } else if (s.mouth === 'whisker' || s.mouth === 'whisker4') {
        mouth = `<line x1="${x0 + 4}" y1="${cy + hb * 0.6}" x2="${x0 - 4}" y2="${cy + hb + 6}" stroke="#0a192f" stroke-width="1.2"/>`;
        if (s.mouth === 'whisker4') {
            mouth += `<line x1="${x0 + 6}" y1="${cy + hb * 0.5}" x2="${x0 + 2}" y2="${cy + hb + 6}" stroke="#0a192f" stroke-width="1"/>`;
        }
    } else if (s.mouth === 'jaw') {
        mouth = `<path d="M${x0} ${cy} L${x0 + 6} ${cy + 3}" stroke="#0a192f" stroke-width="2"/>`;
    }

    // Полосы (окунь)
    let stripes = '';
    if (s.stripes) {
        stripes = [0, 1, 2, 3, 4].map(i =>
            `<line x1="${x0 + 22 + i * 7}" y1="${cy - hb * 0.9}" x2="${x0 + 22 + i * 7}" y2="${cy + hb * 0.4}" stroke="#1e2a22" stroke-width="2" opacity="0.7"/>`
        ).join('');
    }

    // Пятна (таймень)
    let spots = '';
    if (s.spots) {
        spots = [0, 1, 2, 3, 4, 5].map(i =>
            `<circle cx="${x0 + 14 + i * 11}" cy="${cy + (i % 2 ? 3 : -2)}" r="2" fill="#2b1d12" opacity="0.7"/>`
        ).join('');
    }

    // Глаз
    const eye = `<circle cx="${x0 + 10}" cy="${cy - 2}" r="3" fill="#0a192f"/>
                 <circle cx="${x0 + 10}" cy="${cy - 2}" r="1" fill="#e6f1ff"/>`;

    return `
    <svg viewBox="0 0 150 90" class="fish-svg" aria-hidden="true">
        ${dorsal}
        <path d="${body}" fill="${color}"/>
        ${tail}
        ${stripes}
        ${spots}
        ${mouth}
        ${eye}
    </svg>`;
}

// Фото рыбы, если оно есть в данных, иначе рисованный силуэт
function fishMedia(fish) {
    if (!fish.photo || /^https?:|^\/\//i.test(fish.photo)) return fishSVG(fish);
    return `<img class="fish-photo" src="${fish.photo}" alt="${fish.name}" loading="lazy" data-id="${fish.id}">`;
}
