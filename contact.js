// Открывает публичный чат-бот проекта для связи.
(() => {
    document.addEventListener('click', (event) => {
        const trigger = event.target.closest('[data-contact-open]');
        if (!trigger) return;
        event.preventDefault();
        window.open('https://max.ru/se1000001851_bot', '_blank', 'noopener,noreferrer');
    });
})();
