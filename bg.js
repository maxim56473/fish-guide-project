// ==========================================
// ФОН: пузыри, поднимающиеся вверх (canvas 2D)
// Без внешних библиотек. Уважает настройку
// «уменьшить анимацию» в системе.
// ==========================================
(function () {
    const canvas = document.getElementById('bgCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COUNT = window.innerWidth < 768 ? 35 : 80;
    let bubbles = [];
    let w = 0, h = 0;

    function resize() {
        const dpr = window.devicePixelRatio || 1;
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function makeBubble(startAtBottom) {
        return {
            x: Math.random() * w,
            y: startAtBottom ? h + Math.random() * 40 : Math.random() * h,
            r: 1 + Math.random() * 4,
            speed: 0.3 + Math.random() * 0.8,
            wobble: Math.random() * Math.PI * 2,
            alpha: 0.1 + Math.random() * 0.25
        };
    }

    function init() {
        resize();
        bubbles = Array.from({ length: COUNT }, () => makeBubble(false));
    }

    function draw() {
        ctx.clearRect(0, 0, w, h);
        for (const b of bubbles) {
            b.y -= b.speed;
            b.wobble += 0.02;
            const x = b.x + Math.sin(b.wobble) * 8;
            if (b.y + b.r < 0) Object.assign(b, makeBubble(true));

            ctx.beginPath();
            ctx.arc(x, b.y, b.r, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(100, 255, 218, ${b.alpha})`;
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        if (!reduceMotion) requestAnimationFrame(draw);
    }

    window.addEventListener('resize', () => {
        resize();
    });

    init();
    draw();
})();
