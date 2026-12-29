"""Бот MAX проекта «Рыбный гид». Токен читается из bot_token.txt рядом с файлом."""
import json
import os
import pathlib
import re
import secrets
import sqlite3
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import closing

API = 'https://platform-api2.max.ru'
ROOT = pathlib.Path(__file__).resolve().parent
CERTS = ROOT / 'certs'
DB = ROOT / 'support.sqlite3'
PAIR_FILE = ROOT / 'owner-pair-code.txt'
SITE_URL_FILE = ROOT / 'site_url.txt'
TOKEN_FILE = ROOT / 'bot_token.txt'
MAX_MESSAGE = 1000
PENDING_TTL = 900

GREETING = (
    'Рыбный гид | Новосибирская область\n\n'
    'Здесь собраны 16 видов рыб Новосибирской области: как их узнать, где искать и когда ловить. '
    'В приложении есть карточки рыб, календарь активности, правила и памятка безопасности.\n\n'
    'Откройте гид или выберите раздел.'
)
RULES_TEXT = (
    'Правила рыболовства\n'
    'Сроки запрета, минимальный размер и суточные нормы зависят от вида рыбы и водоёма. '
    'Например, судак в Новосибирском водохранилище и в Оби с поймой и притоками разрешён от 33 см, '
    'лещ от 25 см, рак от 9 см.\n\n'
    'Полные правила и актуальная редакция есть в приложении.'
)
SAFETY_TEXT = (
    'Безопасность на воде\n'
    'Перед выходом на рыбалку проверьте прогноз и предупреждения МЧС, '
    'а близким сообщите, куда едете.\n\n'
    '• На лодке - спасательный жилет\n'
    '• Не выходите на тонкий лёд\n'
    '• Не рыбачьте в грозу и сильный ветер\n'
    '• В экстренной ситуации звоните 112'
)
CONTACT_TEXT = (
    'Связь с создателем\n'
    'Напишите сообщение, я передам его автору проекта. Ответ придёт сюда же.'
)
FISH_TEXT = (
    'В справочнике 16 видов рыб Новосибирской области. '
    'Открыть карточки и поиск можно в приложении.'
)
ABOUT_TEXT = (
    '«Рыбный гид» - учебный справочник о рыбах и рыбалке в Новосибирской области.\n'
    'Автор: Максим Бузмаков.'
)
HELP_TEXT = (
    'Команды:\n'
    '/start - меню\n'
    '/fish - рыбы\n'
    '/rules - правила\n'
    '/safety - безопасность\n'
    '/contact - связь с создателем\n'
    '/about - о проекте\n'
    '/help - помощь'
)
CONTACT_PROMPT = 'Напишите сообщение одним текстом. Личные контакты указывать не нужно.'
UNKNOWN_TEXT = 'Не понял сообщение. Выберите раздел в меню или напишите /help.'
NO_SITE_TEXT = 'Сайт сейчас недоступен. Попробуйте позже.'

PENDING = {}


def log(*parts):
    print(time.strftime('%H:%M:%S'), *parts, flush=True)


def tls_context():
    """Добавляет сертификаты Минцифры из комплекта только для соединений бота."""
    context = ssl.create_default_context()
    for name in ('Russian_Trusted_Root_CA', 'Russian_Trusted_Sub_CA', 'Russian_Trusted_Sub_CA_2024'):
        certificate = CERTS / (name + '.cer')
        if certificate.exists():
            data = certificate.read_bytes()
            pem = data.decode('ascii') if data.startswith(b'-----BEGIN CERTIFICATE-----') else ssl.DER_cert_to_PEM_cert(data)
            context.load_verify_locations(cadata=pem)
    return context


TLS = tls_context()


def load_token():
    token = os.environ.pop('MAX_BOT_TOKEN', '').strip()
    if not token and TOKEN_FILE.exists():
        token = TOKEN_FILE.read_text(encoding='utf-8-sig').strip()
    if not token:
        raise SystemExit('Нет токена. Поместите его в bot_token.txt рядом с bot.py.')
    return token


def site_url():
    raw = os.environ.get('FISHGUIDE_SITE_URL', '').strip()
    if not raw and SITE_URL_FILE.exists():
        raw = SITE_URL_FILE.read_text(encoding='utf-8-sig').strip()
    if raw.startswith('https://') and ' ' not in raw and re.match(r'^https://[A-Za-z0-9.-]+(?::\d+)?(?:/.*)?$', raw):
        return raw.rstrip('/')
    return ''


def request(token, path, params=None, body=None, timeout=45):
    url = API + path + ('?' + urllib.parse.urlencode(params) if params else '')
    data = json.dumps(body, ensure_ascii=False).encode('utf-8') if body is not None else None
    req = urllib.request.Request(url, data=data, headers={
        'Authorization': token, 'Content-Type': 'application/json; charset=utf-8'})
    with urllib.request.urlopen(req, timeout=timeout, context=TLS) as response:
        result = json.load(response)
    if result.get('success') is False:
        raise RuntimeError('MAX отклонил запрос')
    return result


def post_message(token, text, chat_id=None, user_id=None, keyboard=None):
    params = {}
    if chat_id is not None and str(chat_id) != '':
        params['chat_id'] = chat_id
    elif user_id is not None and str(user_id) != '':
        params['user_id'] = user_id
    else:
        raise ValueError('Не указан получатель сообщения')
    body = {'text': text}
    if keyboard:
        body['attachments'] = [{'type': 'inline_keyboard', 'payload': {'buttons': keyboard}}]
    return request(token, '/messages', params, body)


def msg_btn(text):
    return {'type': 'message', 'text': text}


def link_btn(text, url):
    return {'type': 'link', 'text': text, 'url': url}


def main_keyboard():
    url = site_url()
    first = link_btn('Открыть Рыбный гид', url + '/') if url else msg_btn('Открыть Рыбный гид')
    return [
        [first],
        [msg_btn('Правила'), msg_btn('Безопасность')],
        [msg_btn('Связь с создателем')],
    ]


def rules_keyboard():
    url = site_url()
    first = link_btn('Открыть правила', url + '/#rules') if url else msg_btn('Открыть правила')
    return [[first], [msg_btn('В меню')]]


def safety_keyboard():
    return [[msg_btn('В меню')]]


def contact_keyboard():
    return [[msg_btn('Написать сообщение')], [msg_btn('В меню')]]


def cancel_keyboard():
    return [[msg_btn('Отмена')]]


def fish_keyboard():
    url = site_url()
    first = link_btn('Открыть Рыбный гид', url + '/') if url else msg_btn('Открыть Рыбный гид')
    return [[first], [msg_btn('В меню')]]


def about_keyboard():
    return [[link_btn('Открыть Рыбный гид', site_url() + '/') if site_url() else msg_btn('Открыть Рыбный гид')],
            [msg_btn('В меню')]]


def init_support():
    with closing(sqlite3.connect(DB)) as db:
        with db:
            db.execute('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
            db.execute("CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, chat_id TEXT NOT NULL DEFAULT '')")
            columns = [row[1] for row in db.execute('PRAGMA table_info(tickets)')]
            if 'chat_id' not in columns:
                db.execute("ALTER TABLE tickets ADD COLUMN chat_id TEXT NOT NULL DEFAULT ''")
        owner = db.execute("SELECT value FROM settings WHERE key='owner'").fetchone()
    if not owner:
        if not PAIR_FILE.exists():
            PAIR_FILE.write_text(secrets.token_urlsafe(18), encoding='utf-8')
    elif PAIR_FILE.exists():
        try:
            PAIR_FILE.unlink()
        except OSError:
            pass


def get_setting(key):
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute('SELECT value FROM settings WHERE key=?', (key,)).fetchone()
    return row[0] if row else None


def set_setting(key, value):
    with closing(sqlite3.connect(DB)) as db:
        with db:
            db.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', (key, str(value)))


def is_owner(user_id):
    owner = get_setting('owner')
    return bool(owner) and str(user_id) == str(owner)


def bind_owner(chat_id, user_id, code):
    owner = get_setting('owner')
    if owner:
        if str(owner) == str(user_id):
            if chat_id is not None:
                set_setting('owner_chat', chat_id)
            return 'Создатель уже привязан. Ответ на обращения: /reply номер текст', True
        return 'Не удалось выполнить привязку.', False
    if not PAIR_FILE.exists():
        return 'Код привязки уже не действует. Перезапустите START.bat.', False
    expected = PAIR_FILE.read_text(encoding='utf-8-sig').strip()
    if not expected or not secrets.compare_digest(code, expected):
        return 'Код привязки не подошёл.', False
    set_setting('owner', str(user_id))
    if chat_id is not None:
        set_setting('owner_chat', chat_id)
    try:
        PAIR_FILE.unlink()
    except OSError:
        pass
    return 'Аккаунт создателя привязан. Ответ на обращения: /reply номер текст', True


def create_ticket(user_id, chat_id):
    with closing(sqlite3.connect(DB)) as db:
        with db:
            cursor = db.execute('INSERT INTO tickets (user_id, chat_id) VALUES (?, ?)', (str(user_id), str(chat_id or '')))
            return cursor.lastrowid


def get_ticket(number):
    with closing(sqlite3.connect(DB)) as db:
        return db.execute('SELECT user_id, chat_id FROM tickets WHERE id=?', (int(number),)).fetchone()


def set_pending(user_id):
    PENDING[str(user_id)] = time.time()


def is_pending(user_id):
    stamp = PENDING.get(str(user_id))
    if stamp is None:
        return False
    if time.time() - stamp > PENDING_TTL:
        PENDING.pop(str(user_id), None)
        return False
    return True


def clear_pending(user_id):
    PENDING.pop(str(user_id), None)


def respond(token, chat_id, user_id, text, keyboard=None):
    post_message(token, text, chat_id=chat_id, user_id=user_id, keyboard=keyboard)


def show_main(token, chat_id, user_id):
    respond(token, chat_id, user_id, GREETING, main_keyboard())


def show_rules(token, chat_id, user_id):
    respond(token, chat_id, user_id, RULES_TEXT, rules_keyboard())


def show_safety(token, chat_id, user_id):
    respond(token, chat_id, user_id, SAFETY_TEXT, safety_keyboard())


def show_contact(token, chat_id, user_id):
    respond(token, chat_id, user_id, CONTACT_TEXT, contact_keyboard())


def show_fish(token, chat_id, user_id):
    respond(token, chat_id, user_id, FISH_TEXT, fish_keyboard())


def show_about(token, chat_id, user_id):
    respond(token, chat_id, user_id, ABOUT_TEXT, about_keyboard())


def show_help(token, chat_id, user_id):
    respond(token, chat_id, user_id, HELP_TEXT, [[msg_btn('В меню')]])


def ask_contact(token, chat_id, user_id):
    set_pending(user_id)
    respond(token, chat_id, user_id, CONTACT_PROMPT, cancel_keyboard())


def send_to_owner(token, text):
    owner = get_setting('owner')
    if not owner:
        return False
    owner_chat = get_setting('owner_chat')
    post_message(token, text, chat_id=owner_chat or None, user_id=owner)
    return True


def deliver_contact(token, chat_id, user_id, text):
    text = text.strip()
    if not text:
        respond(token, chat_id, user_id, UNKNOWN_TEXT, [[msg_btn('В меню')]])
        return
    if len(text) > MAX_MESSAGE:
        respond(token, chat_id, user_id, f'Сообщение слишком длинное. Максимум {MAX_MESSAGE} символов.', [[msg_btn('В меню')]])
        return
    if not get_setting('owner'):
        respond(token, chat_id, user_id, 'Связь с создателем пока не подключена. Создателю нужно привязать аккаунт командой /owner.', [[msg_btn('В меню')]])
        return
    number = create_ticket(user_id, chat_id)
    try:
        send_to_owner(token, f'Обращение #{number}:\n{text}\n\nОтветить: /reply {number} текст')
    except (OSError, ValueError, RuntimeError, urllib.error.HTTPError):
        log('Не удалось передать обращение создателю')
        respond(token, chat_id, user_id, 'Не удалось передать сообщение. Попробуйте позже.', [[msg_btn('В меню')]])
        return
    respond(token, chat_id, user_id, 'Сообщение отправлено создателю. Ответ появится здесь.', [[msg_btn('В меню')]])


def handle_owner(token, chat_id, user_id, text):
    parts = text.split(maxsplit=1)
    if len(parts) < 2 or not parts[1].strip():
        respond(token, chat_id, user_id, 'Формат: /owner код привязки. Код показывает START.bat при запуске.', [[msg_btn('В меню')]])
        return
    message, _ = bind_owner(chat_id, user_id, parts[1].strip())
    respond(token, chat_id, user_id, message, [[msg_btn('В меню')]])


def handle_reply(token, chat_id, user_id, text):
    if not is_owner(user_id):
        respond(token, chat_id, user_id, 'Команда доступна только создателю.', [[msg_btn('В меню')]])
        return
    parts = text.split(maxsplit=2)
    if len(parts) < 3 or not parts[1].isdigit() or not parts[2].strip():
        respond(token, chat_id, user_id, 'Формат: /reply номер текст.', [[msg_btn('В меню')]])
        return
    ticket = get_ticket(int(parts[1]))
    if not ticket:
        respond(token, chat_id, user_id, 'Обращение с таким номером не найдено.', [[msg_btn('В меню')]])
        return
    ticket_user, ticket_chat = ticket
    try:
        post_message(token, 'Ответ создателя:\n' + parts[2].strip(), chat_id=ticket_chat or None, user_id=ticket_user)
    except (OSError, ValueError, RuntimeError, urllib.error.HTTPError):
        respond(token, chat_id, user_id, 'Не удалось отправить ответ пользователю.', [[msg_btn('В меню')]])
        return
    respond(token, chat_id, user_id, 'Ответ отправлен.', [[msg_btn('В меню')]])


def handle_user_message(token, chat_id, user_id, raw):
    raw = (raw or '').strip()
    low = re.sub(r'\s+', ' ', raw.lower().replace('ё', 'е'))

    if raw.startswith('/owner'):
        clear_pending(user_id)
        handle_owner(token, chat_id, user_id, raw)
        return
    if raw.startswith('/reply'):
        clear_pending(user_id)
        handle_reply(token, chat_id, user_id, raw)
        return
    if raw.startswith('/send'):
        clear_pending(user_id)
        payload = raw[5:].strip()
        if payload:
            deliver_contact(token, chat_id, user_id, payload)
        else:
            ask_contact(token, chat_id, user_id)
        return

    if is_pending(user_id):
        if low == 'отмена':
            clear_pending(user_id)
            respond(token, chat_id, user_id, 'Хорошо, отменил.', [[msg_btn('В меню')]])
            return
        if not raw.startswith('/'):
            clear_pending(user_id)
            deliver_contact(token, chat_id, user_id, raw)
            return
        clear_pending(user_id)

    if raw.startswith('/'):
        command = raw.split(maxsplit=1)[0].split('@')[0].lower()
        if command in ('/start', '/menu'):
            show_main(token, chat_id, user_id)
        elif command == '/help':
            show_help(token, chat_id, user_id)
        elif command == '/rules':
            show_rules(token, chat_id, user_id)
        elif command == '/safety':
            show_safety(token, chat_id, user_id)
        elif command == '/fish':
            show_fish(token, chat_id, user_id)
        elif command == '/contact':
            show_contact(token, chat_id, user_id)
        elif command == '/about':
            show_about(token, chat_id, user_id)
        else:
            respond(token, chat_id, user_id, 'Такой команды нет. Напишите /help или выберите раздел в меню.',
                    [[msg_btn('В меню')]])
        return

    if low in ('старт', 'привет', 'начать', 'меню', 'в меню'):
        show_main(token, chat_id, user_id)
    elif low == 'помощь':
        show_help(token, chat_id, user_id)
    elif low == 'правила':
        show_rules(token, chat_id, user_id)
    elif low == 'безопасность':
        show_safety(token, chat_id, user_id)
    elif low == 'связь с создателем':
        show_contact(token, chat_id, user_id)
    elif low == 'написать сообщение':
        ask_contact(token, chat_id, user_id)
    elif low == 'отмена':
        clear_pending(user_id)
        respond(token, chat_id, user_id, 'Хорошо, отменил.', [[msg_btn('В меню')]])
    elif low in ('рыбы', 'рыба'):
        show_fish(token, chat_id, user_id)
    elif low in ('о проекте', 'о боте'):
        show_about(token, chat_id, user_id)
    elif low in ('открыть рыбный гид', 'открыть правила'):
        respond(token, chat_id, user_id, NO_SITE_TEXT, [[msg_btn('В меню')]])
    else:
        respond(token, chat_id, user_id, UNKNOWN_TEXT, [[msg_btn('В меню')]])


def handle_update(token, event):
    kind = event.get('update_type')
    if kind == 'bot_started':
        chat_id = event.get('chat_id')
        if chat_id is None:
            chat = event.get('chat') or {}
            chat_id = chat.get('chat_id')
        user = event.get('user') or {}
        user_id = user.get('user_id') or event.get('user_id')
        show_main(token, chat_id, user_id)
        return
    if kind != 'message_created':
        return
    message = event.get('message') or {}
    sender = message.get('sender') or {}
    if sender.get('is_bot'):
        return
    user_id = sender.get('user_id')
    if user_id is None:
        return
    recipient = message.get('recipient') or {}
    if recipient.get('chat_type') not in (None, 'dialog'):
        return
    chat_id = recipient.get('chat_id')
    if chat_id is None:
        chat = message.get('chat') or {}
        chat_id = chat.get('chat_id')
    text = (message.get('body') or {}).get('text') or ''
    handle_user_message(token, chat_id, user_id, text)


def main():
    token = load_token()
    me = None
    last_error = None
    for attempt in range(3):
        try:
            me = request(token, '/me')
            break
        except urllib.error.HTTPError as exc:
            raise SystemExit(f'MAX вернул HTTP {exc.code}. Проверьте токен и доступ бота.')
        except (OSError, ValueError, RuntimeError) as exc:
            last_error = exc
            if attempt < 2:
                time.sleep(3)
    if me is None:
        raise SystemExit(f'Ошибка подключения к MAX: {type(last_error).__name__}: {last_error}')
    init_support()
    username = me.get('username') or 'bot'
    log('Бот запущен:', '@' + str(username), '| сайт:', site_url() or 'не задан')
    marker = None
    while True:
        try:
            params = {'timeout': 30, 'limit': 100}
            if marker is not None:
                params['marker'] = marker
            updates = request(token, '/updates', params)
            for event in updates.get('updates', []):
                try:
                    handle_update(token, event)
                except urllib.error.HTTPError as exc:
                    log('Ошибка обработки события: HTTP', exc.code)
                except (OSError, ValueError, RuntimeError) as exc:
                    log('Ошибка обработки события:', type(exc).__name__, str(exc)[:160])
            if updates.get('marker') is not None:
                marker = updates.get('marker')
        except urllib.error.HTTPError as exc:
            if exc.code in (401, 403, 409):
                raise SystemExit('MAX отклонил доступ. Проверьте токен и отсутствие Webhook у бота.')
            log('Ошибка HTTP', exc.code, '- повтор через 5 секунд')
            time.sleep(5)
        except (OSError, ValueError, RuntimeError) as exc:
            log('Ошибка соединения с MAX:', type(exc).__name__, '- повтор через 5 секунд')
            time.sleep(5)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('\nБот остановлен.')
