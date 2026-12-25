import re
import os
import json
import math
import random
import string
import threading
from datetime import datetime, date, time
from urllib.parse import urlparse, parse_qs
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler


USERS_FILE = "users.json"
COUCH_DB_FILE = "couch_db.json"
PHOTO_DIR = "user_photo"
PORT = 8000
WORK_PLAN_FILE = "work_plan.json"

# ============ БРОНИ (booking_requests в couch_db) ============

BOOKING_STATUS_PENDING = "pending"
BOOKING_STATUS_APPROVED = "approved"
BOOKING_STATUS_REJECTED = "rejected"


def _find_booking(container, request_id):
    """Ищет заявку в couch_db (по всем тренерам/клиентам) и возвращает (couch_card, client, request)."""
    for c in read_couch_db():
        if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
            continue
        for cl in c["clients"]:
            if not isinstance(cl, dict):
                continue
            for req in cl.get("booking_requests", []) or []:
                if isinstance(req, dict) and str(req.get("id")) == str(request_id):
                    return c, cl, req
    return None, None, None


def _next_booking_id():
    max_id = 0
    for c in read_couch_db():
        if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
            continue
        for cl in c["clients"]:
            if not isinstance(cl, dict):
                continue
            for req in cl.get("booking_requests", []) or []:
                if isinstance(req, dict):
                    try:
                        rid = int(req.get("id") or 0)
                        if rid > max_id:
                            max_id = rid
                    except (TypeError, ValueError):
                        pass
    return max_id + 1

def read_type_icons():
    ensure_work_plan_file()
    try:
        with open(WORK_PLAN_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (json.JSONDecodeError, OSError):
        return []
    if isinstance(data, dict) and isinstance(data.get("type_icon"), list):
        return data["type_icon"]
    return []
def ensure_work_plan_file():
    if not os.path.exists(WORK_PLAN_FILE):
        with open(WORK_PLAN_FILE, "w", encoding="utf-8") as f:
            json.dump({"plans": []}, f, ensure_ascii=False, indent=2)


def read_work_plans():
    ensure_work_plan_file()
    try:
        with open(WORK_PLAN_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (json.JSONDecodeError, OSError):
        return []
    if isinstance(data, dict) and isinstance(data.get("plans"), list):
        return data["plans"]
    if isinstance(data, list):
        return data
    return []


def write_work_plans(plans):
    type_icon = read_type_icons()
    data = {"plans": plans}
    if type_icon:
        data["type_icon"] = type_icon
    with open(WORK_PLAN_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def _find_work_plan(plan_id):
    if plan_id is None:
        return None
    for p in read_work_plans():
        if isinstance(p, dict) and str(p.get("id_plan")) == str(plan_id):
            return p
    return None


def _workout_duration_seconds(plan):
    """sum(sets[].time) + relax * (всего подходов - 1)."""
    if not isinstance(plan, dict):
        return 0
    total = 0.0
    sets_total = 0
    for ex in plan.get("exercise", []) or []:
        if not isinstance(ex, dict):
            continue
        for s in ex.get("sets") or []:
            if not isinstance(s, dict):
                continue
            try:
                total += float(s.get("time") or 0)
            except (TypeError, ValueError):
                pass
            sets_total += 1
    try:
        relax = float(plan.get("relax") or 0)
    except (TypeError, ValueError):
        relax = 0.0
    if sets_total > 1:
        total += relax * (sets_total - 1)
    return total

def ensure_users_file():
    if not os.path.exists(USERS_FILE):
        with open(USERS_FILE, "w", encoding="utf-8") as f:
            json.dump([], f, ensure_ascii=False, indent=2)
        print(f"Создан новый файл {USERS_FILE}")


def ensure_couch_db_file():
    if not os.path.exists(COUCH_DB_FILE):
        with open(COUCH_DB_FILE, "w", encoding="utf-8") as f:
            json.dump([], f, ensure_ascii=False, indent=2)
        print(f"Создан новый файл {COUCH_DB_FILE}")


def ensure_photo_dir():
    if not os.path.isdir(PHOTO_DIR):
        os.makedirs(PHOTO_DIR, exist_ok=True)
        print(f"Создана папка {PHOTO_DIR}")


def read_users():
    ensure_users_file()
    try:
        with open(USERS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def write_users(users):
    tmp = USERS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(users, f, ensure_ascii=False, indent=2)
    os.replace(tmp, USERS_FILE)

# ============ ЧАТЫ (chats.json) ============

CHATS_FILE = "chats.json"
_chats_lock = threading.Lock()


def read_chats():
    try:
        with open(CHATS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return []
    except json.JSONDecodeError:
        return []
    return data if isinstance(data, list) else []


def write_chats(chats):
    with open(CHATS_FILE, "w", encoding="utf-8") as f:
        json.dump(chats, f, ensure_ascii=False, indent=2)


def _find_chat(chats, id_a, id_b):
    """Чат двух пользователей независимо от того, кто в списке первый."""
    a, b = str(id_a), str(id_b)
    for chat in chats:
        if not isinstance(chat, dict):
            continue
        first = str(chat.get("interlocutor_1"))
        second = str(chat.get("interlocutor_2"))
        if (first == a and second == b) or (first == b and second == a):
            return chat
    return None


def add_message(sender, recipient, text, media=None):
    """Добавляет сообщение в chats.json и возвращает сохранённый вариант."""
    with _chats_lock:
        chats = read_chats()
        chat = _find_chat(chats, sender, recipient)
        if chat is None:
            chat = {
                "interlocutor_1": sender,
                "interlocutor_2": recipient,
                "messages": [],
            }
            chats.append(chat)

        message = {
                "sender": sender,
                "recipient": recipient,
                "message": text,
                "media": media,
                "read": False,
                "date": datetime.now().isoformat(timespec="seconds"),
        }

    chat.setdefault("messages", []).append(message)
    write_chats(chats)
    return message
def mark_chat_read(user, interlocutor):
    """Помечает прочитанными все сообщения, адресованные user."""
    with _chats_lock:
        chats = read_chats()
        chat = _find_chat(chats, user, interlocutor)
        if chat is None:
            return 0
        changed = 0
        for m in chat.get("messages", []):
            if (
                    isinstance(m, dict)
                    and str(m.get("recipient")) == str(user)
                    and m.get("read") is False
            ):
                m["read"] = True
                changed += 1
        if changed:
            write_chats(chats)
        return changed

def read_couch_db():
    ensure_couch_db_file()
    try:
        with open(COUCH_DB_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, list):
            return []
        _normalize_couch_db(data)
        return data
    except (json.JSONDecodeError, OSError):
        # НЕ перезаписываем файл! Возможно, его сейчас пишут.
        return []


def write_couch_db(couch_db):
    _normalize_couch_db(couch_db)
    tmp = COUCH_DB_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(couch_db, f, ensure_ascii=False, indent=2)
    os.replace(tmp, COUCH_DB_FILE)  # атомарно


def _empty_client_form():
    return {
        "purpose": "",
        "weight_second": 0,
        "weight_purpose": 0,
        "limitations": [],
    }


def _subscription_has_data(sub):
    """Отличает настоящий старый абонемент от пустого шаблона."""
    if not isinstance(sub, dict):
        return False
    for key in ("start_date", "end_date", "program"):
        if str(sub.get(key) or "").strip():
            return True
    for key in ("quantity", "price", "paid"):
        value = sub.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value:
            return True
    visits = sub.get("visits")
    return isinstance(visits, list) and any(
        isinstance(visit, dict) and (visit.get("date") or visit.get("status"))
        for visit in visits
    )

def _parse_visit_dt(value):
    if not isinstance(value, str):
        return None
    value = value.strip()
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def _find_next_visit(client_id):
    """Ближайший визит с датой >= сегодня (включая сегодня).
    Возвращает (visit, is_today) или (None, False)."""
    today = date.today()
    upcoming = None  # (datetime, visit)
    for couch in read_couch_db():
        if not isinstance(couch, dict) or not isinstance(couch.get("clients"), list):
            continue
        for client in couch.get("clients", []):
            if not isinstance(client, dict) or str(client.get("client_id")) != str(client_id):
                continue
            for sub in client.get("subscriptions", []) or []:
                if not isinstance(sub, dict):
                    continue
                for visit in sub.get("visits", []) or []:
                    if not isinstance(visit, dict):
                        continue
                    raw = str(visit.get("date", "")).strip()
                    if not raw:
                        continue
                    dt = _parse_visit_dt(raw)
                    if dt is None:
                        continue
                    # только будущие/сегодняшние
                    if dt.date() < today:
                        continue
                    # статусы carried_out/written_off — прошедшие/неактуальные, пропускаем,
                    # если это не сегодня (сегодня carried_out показывать можно)
                    if visit.get("status") in ("written_off",):
                        continue
                    if upcoming is None or dt < upcoming[0]:
                        upcoming = (dt, visit)
    if upcoming is None:
        return None, False
    dt, visit = upcoming
    return visit, (dt.date() == today)

def _normalize_client_subscriptions(client):
    """Приводит карточку клиента к формату subscriptions: [...]."""
    if not isinstance(client, dict):
        return []

    # Раньше здесь был один объект subscription. Оставляем его в списке,
    # чтобы уже существующие данные не потерялись после обновления.
    legacy = client.pop("subscription", None)
    subscriptions = client.get("subscriptions")
    if not isinstance(subscriptions, list):
        subscriptions = [legacy] if _subscription_has_data(legacy) else []
        client["subscriptions"] = subscriptions

    subscriptions = [sub for sub in subscriptions if isinstance(sub, dict)]
    client["subscriptions"] = subscriptions

    used_ids = set()
    for sub in subscriptions:
        sub_id = sub.get("subscription_id")
        if isinstance(sub_id, int) and not isinstance(sub_id, bool) and sub_id > 0 and sub_id not in used_ids:
            used_ids.add(sub_id)

    next_id = max(used_ids, default=0) + 1
    seen_ids = set()
    for sub in subscriptions:
        sub_id = sub.get("subscription_id")
        valid_id = (
            isinstance(sub_id, int)
            and not isinstance(sub_id, bool)
            and sub_id > 0
            and sub_id not in seen_ids
        )
        if not valid_id:
            sub["subscription_id"] = next_id
            next_id += 1
            sub_id = sub["subscription_id"]
        seen_ids.add(sub_id)

    return subscriptions


def _normalize_couch_db(couch_db):
    for card in couch_db:
        if not isinstance(card, dict) or not isinstance(card.get("clients"), list):
            continue
        for client in card["clients"]:
            if isinstance(client, dict):
                _normalize_client_subscriptions(client)


def _next_client_id(users, couch_db):
    """Следующий id, свободный и среди пользователей, и среди клиентов тренеров."""
    used_ids = set()
    for user in users:
        if isinstance(user, dict):
            raw_id = user.get("id")
            if isinstance(raw_id, int) and not isinstance(raw_id, bool):
                used_ids.add(raw_id)
    for card in couch_db:
        if not isinstance(card, dict) or not isinstance(card.get("clients"), list):
            continue
        for client in card["clients"]:
            if isinstance(client, dict):
                raw_id = client.get("client_id")
                if isinstance(raw_id, int) and not isinstance(raw_id, bool):
                    used_ids.add(raw_id)
    return max(used_ids, default=-1) + 1


def _parse_index(value):
    """Неотрицательный целочисленный индекс или None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, float):
        return int(value) if math.isfinite(value) and value >= 0 and value.is_integer() else None
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _find_subscription(client, raw_index):
    subscriptions = _normalize_client_subscriptions(client)
    index = _parse_index(raw_index)
    if index is None or index >= len(subscriptions):
        return None, None
    return index, subscriptions[index]


def _apply_client_fields(target, data):
    """Общие правила редактирования полей для аккаунта и локального клиента."""
    for field in ("gender", "age", "height", "weight", "purpose", "phone", "social"):
        if field not in data:
            continue

        raw = data.get(field)
        if field == "gender":
            value = str(raw or "").strip()
            if value in ("man", "woman"):
                target[field] = value
        elif field == "purpose":
            value = str(raw or "").strip()
            if value in ("maintenance", "loss", "gain"):
                target[field] = value
                if isinstance(target.get("form"), dict):
                    target["form"]["purpose"] = value
        elif field in ("age", "height"):
            try:
                value = int(float(raw))
            except (TypeError, ValueError, OverflowError):
                continue
            low, high = (1, 120) if field == "age" else (50, 250)
            target[field] = max(low, min(high, value))
        elif field == "weight":
            try:
                value = float(raw)
            except (TypeError, ValueError):
                continue
            if math.isfinite(value):
                target[field] = max(20.0, min(300.0, value))
        elif field == "phone":
            target[field] = _normalize_phone(raw or "")
        elif field == "social":
            target[field] = str(raw or "").strip()


def _local_client_payload(local_client, couch_card):
    form = local_client.get("form") if isinstance(local_client.get("form"), dict) else {}
    gender = local_client.get("gender")
    payload = {
        "id": local_client.get("client_id"),
        "type": "client",
        "first_name": local_client.get("first_name", ""),
        "last_name": local_client.get("last_name", ""),
        "phone": local_client.get("phone", ""),
        "photo": local_client.get("photo", "src/no_photo.png"),
        "social": local_client.get("social") or "",
        "gender": gender if gender in ("man", "woman") else "man",
        "purpose": local_client.get("purpose") or form.get("purpose") or "",
        "age": local_client.get("age", 18),
        "height": local_client.get("height", 170),
        "weight": local_client.get("weight", 75),
        "couch": couch_card.get("code", "") if couch_card else "",
        "local": True,
    }
    if isinstance(local_client.get("metering"), list):
        payload["metering"] = local_client["metering"]
    return payload



def _parse_date(s):
    if not isinstance(s, str):
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def generate_photo_name(ext=".jpg"):
    alphabet = string.ascii_letters + string.digits
    name = "".join(random.choice(alphabet) for _ in range(8))
    return f"{name}{ext}"


def generate_couch_code():
    alphabet = string.ascii_uppercase + string.digits
    return "".join(random.choice(alphabet) for _ in range(8))


def detect_ext_from_data_url(data_url):
    match = re.match(r"data:image/(\w+);base64,", data_url or "")
    if not match:
        return ".jpg"
    img_type = match.group(1).lower()
    if img_type == "jpeg":
        return ".jpg"
    if img_type in ("png", "webp", "gif", "bmp"):
        return "." + img_type
    return ".jpg"


def _normalize_phone(s):
    digits = re.sub(r"\D", "", s or "")
    if not digits:
        return ""
    if digits.startswith("8"):
        digits = "7" + digits[1:]
    if not digits.startswith("7"):
        digits = "7" + digits
    digits = digits[:11]
    rest = digits[1:]
    result = "+7"
    if len(rest) > 0:
        result += " (" + rest[:3]
    if len(rest) >= 3:
        result += ") " + rest[3:6]
    if len(rest) >= 6:
        result += "-" + rest[6:8]
    if len(rest) >= 8:
        result += "-" + rest[8:10]
    return result


class Handler(SimpleHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            return None

    def _find_client_by_phone(self, phone, couch_db=None):
        """Ищем локального клиента в couch_db по телефону."""
        if couch_db is None:
            couch_db = read_couch_db()
        for c in couch_db:
            if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                continue
            for cl in c["clients"]:
                if isinstance(cl, dict) and _normalize_phone(cl.get("phone", "")) == phone:
                    return c, cl, couch_db
        return None, None, couch_db

    def _find_couch_card_for_client(self, client, client_id, couch_db):
        """Карточка тренера зарегистрированного клиента или локального клиента."""
        if client is not None:
            code = str(client.get("couch", "") or "").strip().upper()
            if not code:
                return None
            return next(
                (
                    c for c in couch_db
                    if isinstance(c, dict) and str(c.get("code", "")).upper() == code
                ),
                None,
            )

        # У локального клиента нет аккаунта, поэтому ищем его по client_id.
        for c in couch_db:
            if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                continue
            if any(isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id) for cl in c["clients"]):
                return c
        return None

    def _find_card_client(self, couch_card, client_id):
        if not isinstance(couch_card, dict) or not isinstance(couch_card.get("clients"), list):
            return None
        return next(
            (
                cl for cl in couch_card["clients"]
                if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id)
            ),
            None,
        )

    def _load_client_subscription(self, client_id, raw_sub_index):
        """Возвращает (couch_db, subscription, (status, error)) для операций с занятиями."""
        users = read_users()
        client = next(
            (u for u in users if isinstance(u, dict) and str(u.get("id")) == str(client_id)),
            None,
        )
        couch_db = read_couch_db()
        couch_card = self._find_couch_card_for_client(client, client_id, couch_db)
        if couch_card is None:
            return None, None, (404, {"error": "Карточка тренера не найдена"})

        target_client = self._find_card_client(couch_card, client_id)
        if target_client is None:
            return None, None, (404, {"error": "Клиент не найден в карточке тренера"})

        _, subscription = _find_subscription(target_client, raw_sub_index)
        if subscription is None:
            return None, None, (400, {"error": "Абонемент не найден"})
        return couch_db, subscription, None

    def do_GET(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)

        if parsed.path == "/api/users":
            self._send_json(200, read_users())
            return

        if parsed.path == "/api/user":
            user_id = (query.get("id") or [None])[0]
            if user_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            users = read_users()
            user = next(
                (u for u in users if isinstance(u, dict) and str(u.get("id")) == str(user_id)),
                None,
            )
            if user is None:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            self._send_json(200, user)
            return

        if parsed.path == "/api/couch":
            couch_id = (query.get("id") or [None])[0]
            if couch_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            couch_db = read_couch_db()
            couch = next(
                (c for c in couch_db if isinstance(c, dict) and str(c.get("couch_id")) == str(couch_id)),
                None,
            )
            if couch is None:
                self._send_json(404, {"error": "Карточка тренера не найдена"})
                return

            self._send_json(200, couch)
            return

        if parsed.path == "/api/couch/by-code":
            code = (query.get("code") or [None])[0]
            if not code:
                self._send_json(400, {"error": "Не передан код"})
                return

            code = str(code).strip().upper()
            couch_db = read_couch_db()
            couch = next(
                (c for c in couch_db if isinstance(c, dict) and str(c.get("code", "")).upper() == code),
                None,
            )
            if couch is None:
                self._send_json(404, {"error": "Тренер с таким кодом не найден"})
                return

            self._send_json(200, couch)
            return

        if parsed.path == "/api/client":
            client_id = (query.get("id") or [None])[0]
            if client_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            users = read_users()
            client = next(
                (u for u in users if isinstance(u, dict) and str(u.get("id")) == str(client_id)),
                None,
            )

            couch_db = read_couch_db()
            couch_card = None
            if client is not None and client.get("couch"):
                couch_card = next(
                    (
                        c for c in couch_db
                        if isinstance(c, dict)
                           and str(c.get("code", "")).upper() == str(client.get("couch", "")).upper()
                    ),
                    None,
                )

            subscriptions = []
            local_client = None

            if client is not None and couch_card and isinstance(couch_card.get("clients"), list):
                for cl in couch_card["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        subscriptions.extend(_normalize_client_subscriptions(cl))
                        break
            elif client is None:
                for c in couch_db:
                    if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                        continue
                    for cl in c["clients"]:
                        if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                            local_client = cl
                            couch_card = c
                            break
                    if local_client is not None:
                        break

                if local_client is not None:
                    client = _local_client_payload(local_client, couch_card)
                    subscriptions.extend(_normalize_client_subscriptions(local_client))

            if client is None:
                self._send_json(404, {"error": "Клиент не найден"})
                return

            # booking_requests из карточки тренера
            booking_requests = []
            if couch_card and isinstance(couch_card.get("clients"), list):
                for cl in couch_card["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        if isinstance(cl.get("booking_requests"), list):
                            booking_requests = cl["booking_requests"]
                        break

            self._send_json(200, {
                "client": client,
                "subscriptions": subscriptions,
                "booking_requests": booking_requests
            })
            return

        if parsed.path == "/api/chats":
            self._send_json(200, read_chats())
            return

        if parsed.path == "/api/next-visit":
            client_id = (query.get("id") or [None])[0]
            if client_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            visit, is_today = _find_next_visit(client_id)
            if visit is None:
                self._send_json(200, {"visit": None})
                return

            plan = _find_work_plan(visit.get("id_work_plan"))
            payload = {
                "date": visit.get("date"),
                "status": visit.get("status"),
                "id_work_plan": visit.get("id_work_plan"),
                "result": visit.get("result", []),
                "type": (plan or {}).get("type"),
                "title": (plan or {}).get("title"),
                "exercise_count": len((plan or {}).get("exercise", []) or []),
                "duration_seconds": _workout_duration_seconds(plan),
                "is_today": bool(is_today),
            }
            self._send_json(200, {"visit": payload})
            return

        if parsed.path == "/api/work-plans":
            author_id = (query.get("author_id") or [None])[0]
            plans = read_work_plans()
            if author_id is not None:
                plans = [
                    p for p in plans
                    if isinstance(p, dict) and str(p.get("author_id")) == str(author_id)
                ]
            summary = []
            for p in plans:
                if not isinstance(p, dict):
                    continue
                summary.append({
                    "id_plan": p.get("id_plan"),
                    "title": p.get("title", ""),
                    "type": p.get("type", ""),
                    "author_id": p.get("author_id"),
                    "exercise_count": len(p.get("exercise", []) or []),
                    "relax": p.get("relax", 0),
                })
            self._send_json(200, summary)
            return

        if parsed.path == "/api/work-plan":
            plan_id = (query.get("id") or [None])[0]
            if plan_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return
            plans = read_work_plans()
            plan = next(
                (p for p in plans if isinstance(p, dict) and str(p.get("id_plan")) == str(plan_id)),
                None,
            )
            if plan is None:
                self._send_json(404, {"error": "План не найден"})
                return
            self._send_json(200, plan)
            return

        if parsed.path == "/api/type-icons":
            self._send_json(200, read_type_icons())
            return

        if parsed.path == "/api/booking/requests":
            client_id = (query.get("client_id") or [None])[0]
            if client_id is None:
                self._send_json(400, {"error": "Не передан client_id"})
                return

            # Найти клиента в couch_db и вернуть его заявки
            for c in read_couch_db():
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        reqs = cl.get("booking_requests") if isinstance(cl.get("booking_requests"), list) else []
                        self._send_json(200, reqs)
                        return
            self._send_json(200, [])
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)

        if parsed.path == "/api/chat/send":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            sender = data.get("sender")
            recipient = data.get("recipient")
            text = str(data.get("message") or "").strip()

            if sender is None or recipient is None:
                self._send_json(400, {"error": "Не передан отправитель или получатель"})
                return
            if not text:
                self._send_json(400, {"error": "Пустое сообщение"})
                return

            message = add_message(sender, recipient, text, data.get("media"))
            self._send_json(201, message)
            return

        if parsed.path == "/api/chat/read":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user = data.get("user")
            interlocutor = data.get("interlocutor")
            if user is None or interlocutor is None:
                self._send_json(400, {"error": "Не передан пользователь или собеседник"})
                return

            changed = mark_chat_read(user, interlocutor)
            self._send_json(200, {"marked": changed})
            return

        if parsed.path == "/api/register":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            first_name = (data.get("first_name") or "").strip()
            last_name = (data.get("last_name") or "").strip()
            phone = _normalize_phone(data.get("phone") or "")
            password = data.get("password") or ""

            if not first_name or not last_name:
                self._send_json(400, {"error": "Введите имя и фамилию"})
                return
            if not phone:
                self._send_json(400, {"error": "Введите номер телефона"})
                return
            if len(password) < 6:
                self._send_json(400, {"error": "Пароль должен быть не менее 6 символов"})
                return

            users = read_users()
            if any(
                    isinstance(u, dict)
                    and (
                            _normalize_phone(u.get("phone", "")) == phone
                            or (
                                    isinstance(u.get("auth"), dict)
                                    and _normalize_phone(u["auth"].get("phone", "")) == phone
                            )
                    )
                            for u in users
            ):
                self._send_json(409, {"error": "Пользователь с таким телефоном уже существует"})
                return

            # если есть локальный клиент с тем же телефоном в couch_db — привязываем
            couch_db = read_couch_db()
            new_id = _next_client_id(users, couch_db)
            couch_code = ""
            couch_card, local_client, couch_db = self._find_client_by_phone(phone, couch_db)
            if couch_card is not None and local_client is not None:
                local_client["client_id"] = new_id
                couch_code = str(couch_card.get("code", "")).upper()
                write_couch_db(couch_db)

            new_user = {
                "id": new_id,
                "type": "client",
                "first_name": first_name,
                "last_name": last_name,
                "photo": "src/no_photo.png",
                "social": "",
                "phone": phone,
                "gender": "man",
                "purpose": "maintenance",
                "age": 18,
                "height": 170,
                "weight": 75,
                "auth": {"phone": phone, "password": password},
                "couch": couch_code,
                "metrics": [],
            }

            users.append(new_user)
            write_users(users)
            self._send_json(201, {"user": new_user})
            return

        if parsed.path == "/api/login":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            phone = _normalize_phone(data.get("phone") or "")
            password = data.get("password") or ""

            if not phone or not password:
                self._send_json(400, {"error": "Введите телефон и пароль"})
                return

            users = read_users()
            user = next(
                (
                    u
                    for u in users
                    if isinstance(u, dict)
                       and isinstance(u.get("auth"), dict)
                       and _normalize_phone(u["auth"].get("phone", "")) == phone
                       and str(u["auth"].get("password", "")) == password
                ),
                None,
            )

            if user is None:
                self._send_json(401, {"error": "Неверный телефон или пароль"})
                return

            self._send_json(200, {"user": user})
            return

        if parsed.path == "/api/user/photo":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            photo = data.get("photo")
            if user_id is None or not photo:
                self._send_json(400, {"error": "Не переданы id или фото"})
                return

            if isinstance(photo, str) and photo.startswith("data:image/"):
                ext = detect_ext_from_data_url(photo)
                try:
                    base64_part = photo.split(",", 1)[1]
                except IndexError:
                    self._send_json(400, {"error": "Некорректный data URL"})
                    return

                import base64
                try:
                    raw_bytes = base64.b64decode(base64_part)
                except Exception:
                    self._send_json(400, {"error": "Не удалось декодировать изображение"})
                    return

                ensure_photo_dir()
                filename = generate_photo_name(ext)
                full_path = os.path.join(PHOTO_DIR, filename)

                attempts = 0
                while os.path.exists(full_path) and attempts < 10:
                    filename = generate_photo_name(ext)
                    full_path = os.path.join(PHOTO_DIR, filename)
                    attempts += 1

                try:
                    with open(full_path, "wb") as f:
                        f.write(raw_bytes)
                except OSError:
                    self._send_json(500, {"error": "Не удалось сохранить файл"})
                    return

                photo_value = f"{PHOTO_DIR}/{filename}"
            else:
                photo_value = str(photo)

            users = read_users()
            updated = False
            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(user_id):
                    u["photo"] = photo_value
                    updated = True
                    break

            if not updated:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)
            self._send_json(200, {"ok": True, "photo": photo_value})
            return

        if parsed.path == "/api/client/photo":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            photo = data.get("photo")
            if client_id is None or not photo:
                self._send_json(400, {"error": "Не переданы id или фото"})
                return

            if isinstance(photo, str) and photo.startswith("data:image/"):
                ext = detect_ext_from_data_url(photo)
                try:
                    base64_part = photo.split(",", 1)[1]
                except IndexError:
                    self._send_json(400, {"error": "Некорректный data URL"})
                    return

                import base64
                try:
                    raw_bytes = base64.b64decode(base64_part)
                except Exception:
                    self._send_json(400, {"error": "Не удалось декодировать изображение"})
                    return

                ensure_photo_dir()
                filename = generate_photo_name(ext)
                full_path = os.path.join(PHOTO_DIR, filename)

                attempts = 0
                while os.path.exists(full_path) and attempts < 10:
                    filename = generate_photo_name(ext)
                    full_path = os.path.join(PHOTO_DIR, filename)
                    attempts += 1

                try:
                    with open(full_path, "wb") as f:
                        f.write(raw_bytes)
                except OSError:
                    self._send_json(500, {"error": "Не удалось сохранить файл"})
                    return

                photo_value = f"{PHOTO_DIR}/{filename}"
            else:
                photo_value = str(photo)

            users = read_users()
            updated = False
            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(client_id):
                    u["photo"] = photo_value
                    updated = True
                    break

            if updated:
                write_users(users)
                self._send_json(200, {"ok": True, "photo": photo_value})
                return

            couch_db = read_couch_db()
            updated_local = False
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        cl["photo"] = photo_value
                        updated_local = True
                        break
                if updated_local:
                    break

            if updated_local:
                write_couch_db(couch_db)
                self._send_json(200, {"ok": True, "photo": photo_value})
                return

            self._send_json(404, {"error": "Клиент не найден"})
            return

        if parsed.path == "/api/user/profile":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            if user_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            users = read_users()
            updated_user = None

            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(user_id):
                    if "gender" in data:
                        g = str(data.get("gender") or "").strip()
                        if g in ("man", "woman"):
                            u["gender"] = g

                    if "age" in data:
                        try:
                            u["age"] = max(1, min(120, int(float(data.get("age")))))
                        except (TypeError, ValueError):
                            pass

                    if "height" in data:
                        try:
                            u["height"] = max(50, min(250, int(float(data.get("height")))))
                        except (TypeError, ValueError):
                            pass

                    if "weight" in data:
                        try:
                            u["weight"] = max(20, min(300, float(data.get("weight"))))
                        except (TypeError, ValueError):
                            pass

                    if "purpose" in data:
                        p = str(data.get("purpose") or "").strip()
                        if p in ("maintenance", "loss", "gain"):
                            u["purpose"] = p

                    if "phone" in data:
                        u["phone"] = _normalize_phone(data.get("phone") or "")

                    if "social" in data:
                        u["social"] = str(data.get("social") or "").strip()

                    if "couch" in data:
                        u["couch"] = str(data.get("couch") or "").strip()

                    if "first_name" in data:
                        u["first_name"] = str(data.get("first_name") or "").strip()

                    if "last_name" in data:
                        u["last_name"] = str(data.get("last_name") or "").strip()

                    updated_user = u
                    break

            if updated_user is None:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)
            self._send_json(200, {"ok": True, "user": updated_user})
            return

        if parsed.path == "/api/user/trainer":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            couch = (data.get("couch") or "").strip().upper()

            if user_id is None or not couch:
                self._send_json(400, {"error": "Укажите код тренера"})
                return

            users = read_users()
            couch_db = read_couch_db()

            couch_card = next(
                (c for c in couch_db if isinstance(c, dict) and str(c.get("code", "")).upper() == couch),
                None,
            )
            if couch_card is None:
                trainer_exists = any(
                    isinstance(u, dict)
                    and (u.get("type") == "coach" or u.get("type") == "trainer")
                    and str(u.get("username", "")).upper() == couch
                        for u in users
                )
                if not trainer_exists:
                    self._send_json(404, {"error": "Тренер с таким кодом не найден"})
                    return
            else:
                clients = couch_card.get("clients")
                if not isinstance(clients, list):
                    clients = []
                    couch_card["clients"] = clients

                exists = any(
                    isinstance(cl, dict) and str(cl.get("client_id")) == str(user_id)
                        for cl in clients
                )
                if not exists:
                    clients.append({
                        "client_id": int(user_id) if str(user_id).isdigit() else user_id,
                        "form": _empty_client_form(),
                        "subscriptions": []
                    })
                write_couch_db(couch_db)

            updated = False
            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(user_id):
                    u["couch"] = couch
                    updated = True
                    break

            if not updated:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)
            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/user/type":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            new_type = (data.get("type") or "").strip()

            if user_id is None or not new_type:
                self._send_json(400, {"error": "Не переданы id или тип"})
                return

            users = read_users()
            updated = False
            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(user_id):
                    u["type"] = new_type
                    updated = True
                    break

            if not updated:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)

            if new_type in ("coach", "trainer"):
                couch_db = read_couch_db()
                already = any(
                    isinstance(c, dict) and str(c.get("couch_id")) == str(user_id)
                        for c in couch_db
                )
                if not already:
                    code = generate_couch_code()
                    for _ in range(20):
                        if not any(isinstance(c, dict) and str(c.get("code", "")).upper() == code for c in couch_db):
                            break
                        code = generate_couch_code()

                    couch_db.append({
                        "couch_id": int(user_id) if str(user_id).isdigit() else user_id,
                        "code": code,
                        "description": "",
                        "clients": []
                    })
                    write_couch_db(couch_db)

            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/user/create":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            first_name = (data.get("first_name") or "").strip()
            last_name = (data.get("last_name") or "").strip()
            phone = _normalize_phone(data.get("phone") or "")
            couch = (data.get("couch") or "").strip().upper()

            if not first_name or not last_name:
                self._send_json(400, {"error": "Введите имя и фамилию"})
                return
            if not phone:
                self._send_json(400, {"error": "Введите номер телефона"})
                return

            users = read_users()
            existing = next(
                (
                    u for u in users
                    if isinstance(u, dict)
                       and _normalize_phone(u.get("phone", "")) == phone
                ),
                None,
            )

            if existing is not None:
                couch_db = read_couch_db()
                couch_card = next(
                    (c for c in couch_db if isinstance(c, dict) and str(c.get("code", "")).upper() == couch),
                    None,
                )
                if couch_card is not None:
                    clients = couch_card.get("clients")
                    if not isinstance(clients, list):
                        clients = []
                        couch_card["clients"] = clients
                    exists = any(
                        isinstance(cl, dict) and str(cl.get("client_id")) == str(existing.get("id"))
                            for cl in clients
                    )
                    if not exists:
                        clients.append({
                            "client_id": existing.get("id"),
                            "form": _empty_client_form(),
                            "subscriptions": []
                        })
                        write_couch_db(couch_db)
                existing["couch"] = couch or existing.get("couch", "")
                write_users(users)
                self._send_json(200, {"user": existing, "id": existing.get("id")})
                return

            couch_db = read_couch_db()
            couch_card = next(
                (c for c in couch_db if isinstance(c, dict) and str(c.get("code", "")).upper() == couch),
                None,
            )
            if couch_card is None:
                self._send_json(404, {"error": "Карточка тренера не найдена"})
                return

            clients = couch_card.get("clients")
            if not isinstance(clients, list):
                clients = []
                couch_card["clients"] = clients

            new_id = _next_client_id(users, couch_db)

            new_client = {
                "client_id": new_id,
                "first_name": first_name,
                "last_name": last_name,
                "phone": phone,
                "photo": "src/no_photo.png",
                "gender": "man",
                "age": 18,
                "height": 170,
                "weight": 75,
                "purpose": "",
                "social": "",
                "form": _empty_client_form(),
                "subscriptions": []
            }

            clients.append(new_client)
            write_couch_db(couch_db)

            self._send_json(201, {"client": new_client, "id": new_id})
            return

        if parsed.path == "/api/client/update":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            if client_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            users = read_users()
            updated_user = None
            for u in users:
                if isinstance(u, dict) and str(u.get("id")) == str(client_id):
                    _apply_client_fields(u, data)
                    updated_user = u
                    break

            if updated_user is not None:
                write_users(users)
                self._send_json(200, {"ok": True, "client": updated_user})
                return

            # локальный клиент
            couch_db = read_couch_db()
            updated_local = None
            updated_card = None
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        _apply_client_fields(cl, data)
                        updated_local = cl
                        updated_card = c
                        break
                if updated_local is not None:
                    break

            if updated_local is None:
                self._send_json(404, {"error": "Клиент не найден"})
                return

            write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "client": _local_client_payload(updated_local, updated_card)})
            return

        if parsed.path == "/api/client/delete":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            if client_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            users = read_users()
            filtered = [u for u in users if not (isinstance(u, dict) and str(u.get("id")) == str(client_id))]
            if len(filtered) != len(users):
                write_users(filtered)

            couch_db = read_couch_db()
            removed = False
            for c in couch_db:
                if isinstance(c, dict) and isinstance(c.get("clients"), list):
                    before = len(c["clients"])
                    c["clients"] = [
                        cl
                        for cl in c["clients"]
                        if not (isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id))
                    ]
                    if len(c["clients"]) != before:
                        removed = True
            write_couch_db(couch_db)

            if len(filtered) == len(users) and not removed:
                self._send_json(404, {"error": "Клиент не найден"})
                return

            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/client/visit":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            sub_index = data.get("subscription_index")
            visit_index = data.get("visit_index")
            visit_date = data.get("date")
            visit_time = data.get("time")

            if client_id is None or sub_index is None or visit_index is None or not visit_date or not visit_time:
                self._send_json(400, {"error": "Не переданы обязательные параметры"})
                return

            parsed_date = _parse_date(visit_date)
            try:
                parsed_time = time.fromisoformat(visit_time) if isinstance(visit_time, str) else None
            except ValueError:
                parsed_time = None
            if parsed_date is None or parsed_time is None:
                self._send_json(400, {"error": "Некорректные дата или время занятия"})
                return

            index = _parse_index(visit_index)
            if index is None:
                self._send_json(400, {"error": "Некорректный номер занятия"})
                return

            couch_db, sub, error = self._load_client_subscription(client_id, sub_index)
            if error is not None:
                self._send_json(*error)
                return

            visits = sub.get("visits")
            if not isinstance(visits, list):
                visits = []
                sub["visits"] = visits

            capacity = _parse_index(sub.get("quantity")) or 0
            if index >= max(capacity, len(visits)):
                self._send_json(400, {"error": "Номер занятия вне приобретённого абонемента"})
                return

            while len(visits) <= index:
                visits.append({"date": "", "status": ""})

            visit = {
                "date": f"{parsed_date.isoformat()} {parsed_time.strftime('%H:%M')}",
                "status": "carried_out" if data.get("done") is True else "planned",
                "id_work_plan": data.get("id_work_plan"),
                "result": data.get("result", []) if isinstance(data.get("result"), list) else [],
            }
            visits[index] = visit

            write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "visit": visit})
            return

        if parsed.path == "/api/client/visit/delete":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            sub_index = data.get("subscription_index")
            visit_index = data.get("visit_index")

            if client_id is None or sub_index is None or visit_index is None:
                self._send_json(400, {"error": "Не переданы обязательные параметры"})
                return

            index = _parse_index(visit_index)
            if index is None:
                self._send_json(400, {"error": "Некорректный номер занятия"})
                return

            couch_db, sub, error = self._load_client_subscription(client_id, sub_index)
            if error is not None:
                self._send_json(*error)
                return

            visits = sub.get("visits")
            if not isinstance(visits, list) or index >= len(visits):
                self._send_json(400, {"error": "Занятие не найдено"})
                return

            visits[index] = {"date": "", "status": ""}
            write_couch_db(couch_db)
            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/client/visit/status":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            sub_index = data.get("subscription_index")
            visit_index = data.get("visit_index")
            status = (data.get("status") or "").strip()

            if client_id is None or sub_index is None or visit_index is None or status not in ("planned", "carried_out", "written_off"):
                self._send_json(400, {"error": "Не переданы обязательные параметры"})
                return

            index = _parse_index(visit_index)
            if index is None:
                self._send_json(400, {"error": "Некорректный номер занятия"})
                return

            couch_db, sub, error = self._load_client_subscription(client_id, sub_index)
            if error is not None:
                self._send_json(*error)
                return

            visits = sub.get("visits")
            if not isinstance(visits, list) or index >= len(visits):
                self._send_json(400, {"error": "Занятие не найдено"})
                return

            visit = visits[index]
            if not isinstance(visit, dict):
                self._send_json(400, {"error": "Некорректная запись занятия"})
                return

            visit["status"] = status
            write_couch_db(couch_db)
            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/client/subscription/add":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            start_date = (data.get("start_date") or "").strip()
            end_date = (data.get("end_date") or "").strip()
            price = data.get("price", 0)
            quantity = data.get("quantity", 0)
            paid = data.get("paid", 0)

            if client_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return
            if not start_date or not end_date:
                self._send_json(400, {"error": "Укажите даты начала и окончания"})
                return

            parsed_start = _parse_date(start_date)
            parsed_end = _parse_date(end_date)
            if parsed_start is None or parsed_end is None:
                self._send_json(400, {"error": "Укажите даты в формате ГГГГ-ММ-ДД"})
                return
            if parsed_end < parsed_start:
                self._send_json(400, {"error": "Дата окончания не может быть раньше даты начала"})
                return

            try:
                price = float(price)
                paid = float(paid)
            except (TypeError, ValueError):
                self._send_json(400, {"error": "Стоимость и оплата должны быть числами"})
                return
            if not math.isfinite(price) or not math.isfinite(paid) or price < 0 or paid < 0:
                self._send_json(400, {"error": "Стоимость и оплата должны быть неотрицательными числами"})
                return

            try:
                quantity_number = float(quantity)
            except (TypeError, ValueError):
                self._send_json(400, {"error": "Количество тренировок должно быть целым числом"})
                return
            if not math.isfinite(quantity_number) or not quantity_number.is_integer() or quantity_number < 1:
                self._send_json(400, {"error": "Количество тренировок должно быть целым положительным числом"})
                return
            quantity = int(quantity_number)

            users = read_users()
            client = next(
                (u for u in users if isinstance(u, dict) and str(u.get("id")) == str(client_id)),
                None,
            )

            couch_db = read_couch_db()
            couch_card = self._find_couch_card_for_client(client, client_id, couch_db)

            if couch_card is None or not isinstance(couch_card.get("clients"), list):
                self._send_json(404, {"error": "Карточка тренера не найдена"})
                return

            target_client = self._find_card_client(couch_card, client_id)
            if target_client is None:
                target_client = {
                    "client_id": int(client_id) if str(client_id).isdigit() else client_id,
                    "form": _empty_client_form(),
                    "subscriptions": []
                }
                couch_card["clients"].append(target_client)

            subscriptions = _normalize_client_subscriptions(target_client)
            next_subscription_id = max(
                (sub.get("subscription_id", 0) for sub in subscriptions),
                default=0
            ) + 1
            new_subscription = {
                "subscription_id": next_subscription_id,
                "type": "workout",
                "start_date": parsed_start.isoformat(),
                "end_date": parsed_end.isoformat(),
                "quantity": quantity,
                "price": price,
                "paid": paid,
                "visits": [],
                "program": ""
            }
            subscriptions.append(new_subscription)

            write_couch_db(couch_db)
            self._send_json(200, {
                "ok": True,
                "subscription": new_subscription,
                "subscription_index": len(subscriptions) - 1
            })
            return

        if parsed.path == "/api/user/metric":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            metric_name = (data.get("metric") or "").strip()
            value = data.get("value")

            if user_id is None or metric_name not in ("water", "weight", "stress", "sleep"):
                self._send_json(400, {"error": "Неверные параметры метрики"})
                return

            if value is None:
                self._send_json(400, {"error": "Не передано значение"})
                return

            try:
                num = float(value)
            except (TypeError, ValueError):
                self._send_json(400, {"error": "Значение должно быть числом"})
                return

            if metric_name == "water":
                num = max(0.0, round(num * 100) / 100)
            elif metric_name == "stress":
                num = max(0.0, min(5.0, round(num)))
            elif metric_name == "sleep":
                num = max(0.0, round(num * 2) / 2)
            elif metric_name == "weight":
                num = max(0.0, round(num * 2) / 2)

            users = read_users()
            updated = False
            today = date.today().isoformat()

            for u in users:
                if not (isinstance(u, dict) and str(u.get("id")) == str(user_id)):
                    continue

                metrics = u.get("metrics")
                if not isinstance(metrics, list):
                    metrics = []

                today_entry = None
                for m in metrics:
                    if isinstance(m, dict) and m.get("date") == today:
                        today_entry = m
                        break

                if today_entry is None:
                    latest_prev = None
                    latest_prev_date = None
                    for m in metrics:
                        if not isinstance(m, dict):
                            continue
                        d = _parse_date(m.get("date"))
                        if d is None:
                            continue
                        if latest_prev_date is None or d > latest_prev_date:
                            latest_prev_date = d
                            latest_prev = m

                    base_water = latest_prev.get("water", 0) if isinstance(latest_prev, dict) else 0
                    base_weight = latest_prev.get("weight", 0) if isinstance(latest_prev, dict) else 0
                    base_stress = latest_prev.get("stress", 0) if isinstance(latest_prev, dict) else 0
                    base_sleep = latest_prev.get("sleep", 0) if isinstance(latest_prev, dict) else 0

                    today_entry = {
                        "date": today,
                        "water": base_water,
                        "weight": base_weight,
                        "stress": base_stress,
                        "sleep": base_sleep,
                    }
                    metrics.append(today_entry)

                today_entry[metric_name] = num
                u["metrics"] = metrics
                updated = True
                break

            if not updated:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)
            self._send_json(200, {"ok": True, "date": today, "value": num, "entry": today_entry})
            return

        if parsed.path == "/api/work-plan/create":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            author_id = data.get("author_id")
            if author_id is None:
                self._send_json(400, {"error": "Не передан author_id"})
                return

            plans = read_work_plans()
            used_ids = [
                p.get("id_plan") for p in plans
                if isinstance(p, dict)
                   and isinstance(p.get("id_plan"), (int, float))
                   and not isinstance(p.get("id_plan"), bool)
            ]
            new_id = int(max(used_ids, default=10000)) + 1

            plan = {
                "id_plan": new_id,
                "title": "Новая тренировка",
                "type": "",
                "relax": 120,
                "author_id": author_id,
                "exercise": [],
            }
            plans.append(plan)
            write_work_plans(plans)
            self._send_json(201, plan)
            return
        if parsed.path == "/api/work-plan/update":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            plan_id = data.get("id_plan")
            author_id = data.get("author_id")
            title = (data.get("title") or "").strip()
            plan_type = (data.get("type") or "").strip()
            relax = data.get("relax", 120)
            exercise = data.get("exercise") or []

            if plan_id is None:
                self._send_json(400, {"error": "Не передан id_plan"})
                return
            if author_id is None:
                self._send_json(400, {"error": "Не передан author_id"})
                return
            if not title:
                self._send_json(400, {"error": "Введите название тренировки"})
                return

            plans = read_work_plans()
            target = next(
                (p for p in plans if isinstance(p, dict) and str(p.get("id_plan")) == str(plan_id)),
                None,
            )
            if target is None:
                self._send_json(404, {"error": "План не найден"})
                return
            if str(target.get("author_id")) != str(author_id):
                self._send_json(403, {"error": "Нет прав на редактирование"})
                return

            target["title"] = title
            target["type"] = plan_type
            try:
                relax_num = float(relax)
                if not math.isfinite(relax_num) or relax_num < 0:
                    relax_num = 120.0
            except (TypeError, ValueError):
                relax_num = 120.0
            target["relax"] = relax_num
            target["exercise"] = exercise if isinstance(exercise, list) else []

            write_work_plans(plans)
            self._send_json(200, target)
            return

        if parsed.path == "/api/client/visit/result":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("id")
            sub_index = data.get("subscription_index")
            visit_index = data.get("visit_index")
            result = data.get("result")
            duration = data.get("duration_seconds")

            if client_id is None or sub_index is None or visit_index is None:
                self._send_json(400, {"error": "Не переданы обязательные параметры"})
                return

            index = _parse_index(visit_index)
            if index is None:
                self._send_json(400, {"error": "Некорректный номер занятия"})
                return

            couch_db, sub, error = self._load_client_subscription(client_id, sub_index)
            if error is not None:
                self._send_json(*error)
                return

            visits = sub.get("visits")
            if not isinstance(visits, list) or index >= len(visits):
                self._send_json(400, {"error": "Занятие не найдено"})
                return

            visit = visits[index]
            if not isinstance(visit, dict):
                self._send_json(400, {"error": "Некорректная запись занятия"})
                return

            visit["result"] = result if isinstance(result, list) else []
            if duration is not None:
                try:
                    visit["duration_seconds"] = max(0, int(float(duration)))
                except (TypeError, ValueError):
                    pass
            visit["status"] = "carried_out"

            write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "visit": visit})
            return

        if parsed.path == "/api/work-plan/exercise-video":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            plan_id = data.get("id_plan")
            ex_index = data.get("exercise_index")
            video = data.get("video")

            if plan_id is None or ex_index is None or not video:
                self._send_json(400, {"error": "Не переданы параметры"})
                return

            if not isinstance(video, str) or not video.startswith("data:"):
                self._send_json(400, {"error": "Ожидается data URL видео"})
                return

            try:
                base64_part = video.split(",", 1)[1]
            except IndexError:
                self._send_json(400, {"error": "Некорректный data URL"})
                return

            import base64
            try:
                raw_bytes = base64.b64decode(base64_part)
            except Exception:
                self._send_json(400, {"error": "Не удалось декодировать видео"})
                return

            # расширение из data URL (video/mp4;base64,...)
            ext = ".mp4"
            match = re.match(r"data:video/(\w+);base64,", video)
            if match:
                vtype = match.group(1).lower()
                if vtype == "quicktime":
                    ext = ".mov"
                elif vtype in ("webm", "ogg", "mp4", "3gpp"):
                    ext = "." + vtype

            if not os.path.isdir("video_exercise"):
                os.makedirs("video_exercise", exist_ok=True)

            alphabet = string.ascii_letters + string.digits
            filename = "".join(random.choice(alphabet) for _ in range(10)) + ext
            full_path = os.path.join("video_exercise", filename)

            try:
                with open(full_path, "wb") as f:
                    f.write(raw_bytes)
            except OSError:
                self._send_json(500, {"error": "Не удалось сохранить видео"})
                return

            video_value = f"video_exercise/{filename}"

            plans = read_work_plans()
            target = next(
                (p for p in plans if isinstance(p, dict) and str(p.get("id_plan")) == str(plan_id)),
                None,
            )
            if target is None:
                self._send_json(404, {"error": "План не найден"})
                return

            exercises = target.get("exercise")
            if not isinstance(exercises, list):
                self._send_json(400, {"error": "Некорректный список упражнений"})
                return

            idx = _parse_index(ex_index)
            if idx is None or idx >= len(exercises):
                self._send_json(400, {"error": "Упражнение не найдено"})
                return

            exercises[idx]["video"] = video_value
            write_work_plans(plans)
            self._send_json(200, {"ok": True, "video": video_value})
            return

        if parsed.path == "/api/user/metering":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            user_id = data.get("id")
            if user_id is None:
                self._send_json(400, {"error": "Не передан id"})
                return

            raw_date = (data.get("date") or "").strip()
            parsed = _parse_date(raw_date)
            if parsed is None:
                self._send_json(400, {"error": "Укажите дату в формате ГГГГ-ММ-ДД"})
                return
            date_iso = parsed.isoformat()

            FIELDS = ("chest", "waist", "butt", "shoulder", "thigh", "calves", "neck", "wrist", "weight")
            values = {}
            for field in FIELDS:
                if field not in data:
                    continue
                try:
                    num = float(data.get(field))
                except (TypeError, ValueError):
                    continue
                if math.isfinite(num) and num >= 0:
                    values[field] = round(num, 1)

            if not values:
                self._send_json(400, {"error": "Не переданы значения замеров"})
                return

            def upsert_metering(container):
                metering = container.get("metering")
                if not isinstance(metering, list):
                    metering = []
                entry = None
                for m in metering:
                    if isinstance(m, dict) and m.get("date") == date_iso:
                        entry = m
                        break
                if entry is None:
                    entry = {"date": date_iso}
                    metering.append(entry)
                for f, v in values.items():
                    entry[f] = v
                container["metering"] = metering
                return entry

            # 1) Пользователь в users.json
            users = read_users()
            target_user = next(
                (u for u in users if isinstance(u, dict) and str(u.get("id")) == str(user_id)),
                None,
            )
            if target_user is not None:
                entry = upsert_metering(target_user)
                write_users(users)
                self._send_json(200, {"ok": True, "date": date_iso, "entry": entry})
                return

            # 2) Локальный клиент в couch_db.json
            couch_db = read_couch_db()
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(user_id):
                        entry = upsert_metering(cl)
                        write_couch_db(couch_db)
                        self._send_json(200, {"ok": True, "date": date_iso, "entry": entry})
                        return

            self._send_json(404, {"error": "Клиент не найден"})
            return

            if not updated:
                self._send_json(404, {"error": "Пользователь не найден"})
                return

            write_users(users)
            self._send_json(200, {"ok": True, "date": today, "entry": today_entry})
            return

        if parsed.path == "/api/work-plan/apply-result":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            plan_id = data.get("id_plan")
            result = data.get("result")

            if plan_id is None or not isinstance(result, list):
                self._send_json(400, {"error": "Не переданы id_plan или result"})
                return

            plans = read_work_plans()
            target = next(
                (p for p in plans if isinstance(p, dict) and str(p.get("id_plan")) == str(plan_id)),
                None,
            )
            if target is None:
                self._send_json(404, {"error": "План не найден"})
                return

            exercises = target.get("exercise")
            if not isinstance(exercises, list):
                self._send_json(400, {"error": "Некорректный список упражнений"})
                return

            updated = 0
            for ex_res in result:
                if not isinstance(ex_res, dict):
                    continue
                ex_idx = _parse_index(ex_res.get("exercise_index"))
                if ex_idx is None or ex_idx >= len(exercises):
                    continue
                ex = exercises[ex_idx]
                if not isinstance(ex, dict):
                    continue

                sets = ex.get("sets")
                if not isinstance(sets, list):
                    continue

                for s_res in (ex_res.get("sets") or []):
                    if not isinstance(s_res, dict):
                        continue
                    set_idx = _parse_index(s_res.get("set_index"))
                    if set_idx is None or set_idx >= len(sets):
                        continue
                    if not isinstance(sets[set_idx], dict):
                        sets[set_idx] = {"rep": 0, "weight": 0, "time": target.get("relax", 120)}
                    try:
                        sets[set_idx]["rep"] = int(float(s_res.get("rep") or 0))
                    except (TypeError, ValueError):
                        pass
                    try:
                        sets[set_idx]["weight"] = float(s_res.get("weight") or 0)
                    except (TypeError, ValueError):
                        pass
                    updated += 1

            write_work_plans(plans)
            self._send_json(200, {"ok": True, "updated": updated})
            return

        if parsed.path == "/api/booking/request":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            client_id = data.get("client_id")
            desired_date = (data.get("desired_date") or "").strip()
            desired_time = (data.get("desired_time") or "").strip()

            if client_id is None or not desired_date or not desired_time:
                self._send_json(400, {"error": "Не переданы client_id, дата или время"})
                return

            parsed_d = _parse_date(desired_date)
            if parsed_d is None:
                self._send_json(400, {"error": "Некорректная дата"})
                return

            # Проверка времени
            try:
                parsed_t = time.fromisoformat(desired_time)
            except ValueError:
                self._send_json(400, {"error": "Некорректное время"})
                return

            # Нельзя в прошлое
            now = datetime.now()
            desired_dt = datetime.combine(parsed_d, parsed_t)
            if desired_dt < now:
                self._send_json(400, {"error": "Нельзя записаться на прошедшее время"})
                return

            # Найти карточку тренера и клиента
            couch_db = read_couch_db()
            found_card, found_client = None, None
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if isinstance(cl, dict) and str(cl.get("client_id")) == str(client_id):
                        found_card, found_client = c, cl
                        break
                if found_client:
                    break

            if not found_client:
                self._send_json(404, {"error": "Клиент не найден в карточке тренера"})
                return

            # Проверка: есть активный абонемент?
            subs = found_client.get("subscriptions") or []
            has_active_sub = False
            for sub in subs:
                if not isinstance(sub, dict):
                    continue
                end = _parse_date(sub.get("end_date"))
                if end and end >= date.today():
                    has_active_sub = True
                    break
            if not has_active_sub:
                self._send_json(400, {"error": "Нет активного абонемента"})
                return

            # Проверка: уже есть pending?
            existing = found_client.get("booking_requests") or []
            for req in existing:
                if isinstance(req, dict) and req.get("status") == "pending":
                    self._send_json(409, {"error": "У вас уже есть активная заявка"})
                    return

            # Проверка: уже есть визит на эту дату?
            for sub in subs:
                if not isinstance(sub, dict):
                    continue
                for v in sub.get("visits", []) or []:
                    if isinstance(v, dict) and str(v.get("date", "")).split(" ")[0] == desired_date:
                        self._send_json(409, {"error": "На эту дату уже есть запись"})
                        return

            # Создаём заявку
            new_id = _next_booking_id()
            request_obj = {
                "id": new_id,
                "client_id": int(client_id) if str(client_id).isdigit() else client_id,
                "desired_date": desired_date,
                "desired_time": desired_time,
                "status": "pending",
                "created_at": datetime.now().isoformat(timespec="seconds"),
                "trainer_comment": ""
            }
            existing.append(request_obj)
            found_client["booking_requests"] = existing
            write_couch_db(couch_db)
            self._send_json(201, request_obj)
            return

        if parsed.path == "/api/booking/approve":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            request_id = data.get("request_id")
            desired_date = (data.get("desired_date") or "").strip()
            desired_time = (data.get("desired_time") or "").strip()
            id_work_plan = data.get("id_work_plan")

            if request_id is None or not desired_date or not desired_time:
                self._send_json(400, {"error": "Не переданы параметры"})
                return

            couch_db = read_couch_db()
            found_card, found_client, found_req = None, None, None
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if not isinstance(cl, dict):
                        continue
                    for req in cl.get("booking_requests", []) or []:
                        if isinstance(req, dict) and str(req.get("id")) == str(request_id):
                            found_card, found_client, found_req = c, cl, req
                            break
                    if found_req:
                        break
                if found_req:
                    break

            if not found_req:
                self._send_json(404, {"error": "Заявка не найдена"})
                return

            # Создаём визит в первом активном абонементе (или в том, где есть свободные места)
            subs = found_client.get("subscriptions") or []
            target_sub = None
            target_sub_idx = -1
            for si, sub in enumerate(subs):
                if not isinstance(sub, dict):
                    continue
                end = _parse_date(sub.get("end_date"))
                if not end or end < date.today():
                    continue
                visits = sub.get("visits")
                if not isinstance(visits, list):
                    visits = []
                    sub["visits"] = visits
                quantity = _parse_index(sub.get("quantity")) or 0
                # Ищем свободный слот (первый пустой)
                free_idx = -1
                for vi in range(max(quantity, len(visits))):
                    v = visits[vi] if vi < len(visits) else None
                    if not v or not isinstance(v, dict) or not v.get("date"):
                        free_idx = vi
                        break
                if free_idx >= 0:
                    target_sub = sub
                    target_sub_idx = si
                    break

            if target_sub is None:
                self._send_json(400, {"error": "Нет свободных мест в активном абонементе"})
                return

            # Создаём визит
            visits = target_sub.get("visits")
            while len(visits) <= free_idx:
                visits.append({"date": "", "status": ""})
            visits[free_idx] = {
                "date": f"{desired_date} {desired_time}",
                "status": "planned",
                "id_work_plan": id_work_plan if id_work_plan is not None else None,
                "result": []
            }

            # Заявка → approved
            found_req["status"] = "approved"
            found_req["desired_date"] = desired_date
            found_req["desired_time"] = desired_time
            found_req["trainer_comment"] = ""

            write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "visit": visits[free_idx], "request": found_req})
            return

        if parsed.path == "/api/booking/reject":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            request_id = data.get("request_id")
            if request_id is None:
                self._send_json(400, {"error": "Не передан request_id"})
                return

            couch_db = read_couch_db()
            found_card, found_client, found_req = None, None, None
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if not isinstance(cl, dict):
                        continue
                    for req in cl.get("booking_requests", []) or []:
                        if isinstance(req, dict) and str(req.get("id")) == str(request_id):
                            found_card, found_client, found_req = c, cl, req
                            break
                    if found_req:
                        break
                if found_req:
                    break

            if not found_req:
                self._send_json(404, {"error": "Заявка не найдена"})
                return

            found_req["status"] = "rejected"
            write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "request": found_req})
            return

        if parsed.path == "/api/booking/cancel":
            data = self._read_json_body()
            if data is None:
                self._send_json(400, {"error": "Некорректный JSON"})
                return

            request_id = data.get("request_id")
            if request_id is None:
                self._send_json(400, {"error": "Не передан request_id"})
                return

            couch_db = read_couch_db()
            removed = False
            for c in couch_db:
                if not isinstance(c, dict) or not isinstance(c.get("clients"), list):
                    continue
                for cl in c["clients"]:
                    if not isinstance(cl, dict):
                        continue
                    reqs = cl.get("booking_requests")
                    if not isinstance(reqs, list):
                        continue
                    before = len(reqs)
                    cl["booking_requests"] = [
                        r for r in reqs
                        if not (isinstance(r, dict) and str(r.get("id")) == str(request_id))
                    ]
                    if len(cl["booking_requests"]) != before:
                        removed = True
            if removed:
                write_couch_db(couch_db)
            self._send_json(200, {"ok": True, "removed": removed})
            return

        self._send_json(404, {"error": "Not found"})

    def log_message(self, format, *args):
        print(f"[server] {self.address_string()} - {format % args}")


if __name__ == "__main__":
    ensure_users_file()
    ensure_couch_db_file()
    ensure_work_plan_file()
    ensure_photo_dir()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Сервер запущен: http://localhost:{PORT}")
    print(f"Файл базы: {os.path.abspath(USERS_FILE)}")
    print(f"Файл тренеров: {os.path.abspath(COUCH_DB_FILE)}")
    print(f"Папка фото: {os.path.abspath(PHOTO_DIR)}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nСервер остановлен.")
