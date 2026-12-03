"""خادم إشعارات مقرأة الفاتح (Google Cloud Run).

- /send      : يرسل تنبيهاً محفوظاً (notifs/{id} لصف، أو roster/{طالب}/notifs/{id}) إلى أجهزة أصحابه.
- /announce  : ينشر إعلاناً كتبه المعلم (announcements/{id}) في جرس الطلاب ويرسله إلى جوالاتهم.
- /khatma    : اكتملت ختمة صف: تنبيه واحتفال لكل الصف.
- /challenge : تحدٍّ ودّي بين زميلين: إشعار بالتحدي الجديد، وبالنتيجة عند انتهائه.
- /feedback  : الطالب يرسل ملاحظة (رأيك يهمنا) فيصل تنبيهها إلى أجهزة المعلم.
- /fbmsg     : الطالب يردّ في محادثة الملاحظة فيصل تنبيه فوري للمعلم.
- /ai        : الطالب أرسل واجباً لم يكتمل تحليل تجويده: يحلّله الخادم فوراً ويحفظ النتيجة ويُشعر الطالب.
- /cron      : يستدعيه Cloud Scheduler كل ١٠ دقائق: الإعلانات المجدولة، وتذكيرات الواجبات، وما فات من تحليل التجويد.
نص الإشعار يُقرأ دائماً من قاعدة البيانات لا من الطلب، فلا يستطيع أحد إرسال نص من عنده.
"""
from __future__ import annotations

import base64
import datetime as dt
import hmac
import json
import os
import time
from zoneinfo import ZoneInfo

import firebase_admin
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth, firestore, messaging
from pydantic import BaseModel

PROJECT = os.environ.get("FIREBASE_PROJECT", "quran-c16c8")
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get(
    "ALLOWED_ORIGINS", "https://m3naji-droid.github.io,http://localhost:8000,http://127.0.0.1:8000"
).split(",") if o.strip()]
CRON_SECRET = os.environ.get("CRON_SECRET", "")
# خادم تحليل التجويد، وسرّ مشترك يتعرّف به على هذا الخادم (القيمة نفسها في متغير INTERNAL_SECRET هناك)
TAJWEED_URL = os.environ.get("TAJWEED_URL", "https://fateh-quran-v2-960354071194.europe-west1.run.app").rstrip("/")
AI_SECRET = os.environ.get("AI_SECRET", "")
MADD = {"madd_monfasel": 4, "madd_mottasel": 4, "madd_aared": 4}
AI_GRACE = 5 * 60  # إن أُرسل التسليم وتحليله جارٍ على جهاز الطالب نمهله ٥ دقائق ليكمله
AI_TRIES = 3
TZ = ZoneInfo(os.environ.get("SCHOOL_TZ", "Asia/Riyadh"))

firebase_admin.initialize_app(options={"projectId": PROJECT})
db = firestore.client()

app = FastAPI(title="Fateh Maqraa - Notifications")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET", "POST"], allow_headers=["*"])

# رموز الأجهزة التي لم تعد صالحة (حُذف التطبيق أو أُلغي الإذن) نحذفها
DEAD = (messaging.UnregisteredError, messaging.SenderIdMismatchError)
AR_DIGITS = str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩")
DAYS = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def now_iso() -> str:
    """نفس صيغة toISOString في المتصفح، ليقارن الموقع التواريخ نصياً."""
    t = dt.datetime.now(dt.timezone.utc)
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


def where(q, field, op, value):
    return q.where(filter=firestore.FieldFilter(field, op, value))


def teacher_uid(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول كمعلم.")
    try:
        claims = auth.verify_id_token(authorization[7:])
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول. حدّث الصفحة ثم أعد المحاولة.")
    uid = claims["uid"]
    if not db.collection("teachers").document(uid).get().exists:
        raise HTTPException(403, "هذا الحساب ليس حساب معلم.")
    return uid


# ------------------------------------------------------------ الإرسال
def tokens_for(class_id: str | None = None, students: list[str] | None = None) -> list:
    """أجهزة الطلاب: لطلاب بأعينهم، أو لصف، أو للجميع."""
    base = where(db.collection("pushTokens"), "role", "==", "student")
    if students is not None:
        out = []
        ids = sorted(set(students))
        for i in range(0, len(ids), 30):  # حد «in» في Firestore
            out += list(where(base, "studentId", "in", ids[i:i + 30]).stream())
        return out
    if class_id and class_id != "all":
        base = where(base, "classId", "==", class_id)
    return list(base.stream())


def push(docs: list, n: dict, kind: str | None = None, defer: bool = True) -> dict:
    """يرسل إلى الأجهزة. في أوقات الهدوء تُؤجَّل إشعارات الطلاب إلى الصباح، ويُحترم ما أوقفه الطالب من أنواع."""
    data = {k: str(n.get(k) or "") for k in ("title", "body", "link", "tag")}
    if kind:
        docs = [d for d in docs if kind not in (d.get("mute") or [])]
    deferred = 0
    if defer and quiet(dt.datetime.now(TZ)):
        later = [d for d in docs if d.get("role") == "student"]
        if later:
            db.collection("deferred").document().set({"tokens": [d.reference.path for d in later], "data": data, "at": now_iso()})
            deferred = len(later)
            docs = [d for d in docs if d.get("role") != "student"]
    sent = failed = removed = 0
    for i in range(0, len(docs), 500):
        chunk = docs[i:i + 500]
        msgs = [messaging.Message(
            token=d.get("token"),
            data=data,
            webpush=messaging.WebpushConfig(headers={"Urgency": "high", "TTL": str(3 * 24 * 3600)}),
        ) for d in chunk]
        res = messaging.send_each(msgs)
        for d, r in zip(chunk, res.responses):
            if r.success:
                sent += 1
            else:
                failed += 1
                if isinstance(r.exception, DEAD):
                    d.reference.delete()
                    removed += 1
    return {"sent": sent, "failed": failed, "removed": removed, "deferred": deferred}


def add(stats: dict, r: dict) -> dict:
    return {k: stats.get(k, 0) + r.get(k, 0) for k in ("sent", "failed", "removed", "deferred")}


def flush_deferred() -> int:
    """بعد انتهاء أوقات الهدوء: يرسل الإشعارات المؤجلة."""
    n = 0
    for d in db.collection("deferred").stream():
        x = d.to_dict()
        toks = [s for s in (db.document(p).get() for p in x.get("tokens", [])) if s.exists]
        if toks:
            n += push(toks, x.get("data") or {}, defer=False)["sent"]
        d.reference.delete()
    return n


def notif_ref(notif: str, student: str | None):
    if student:
        return db.collection("roster").document(student).collection("notifs").document(notif)
    return db.collection("notifs").document(notif)


# ------------------------------------------------------------ الإعلانات
def publish_announcement(aid: str) -> dict:
    """ينشئ تنبيهات الإعلان في جرس الطلاب ويرسل الإشعارات. يعمل مرة واحدة لكل إعلان."""
    ref = db.collection("announcements").document(aid)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "الإعلان غير موجود.")
    a = snap.to_dict()
    if a.get("status") == "sent":
        return {"sent": 0, "failed": 0, "removed": 0, "already": True}
    img = bool(a.get("hasImage"))
    n = {
        "type": "ann", "annId": aid, "hasImage": img, "popup": bool(a.get("popup")),
        "imgN": int(a.get("imgN") or (1 if img else 0)), "hasVoice": bool(a.get("hasVoice")), "voiceSec": int(a.get("voiceSec") or 0),
        "act": a.get("act"), "poll": a.get("poll"),
        "title": "📢 " + (a.get("title") or "إعلان من معلمك"),
        "body": a.get("body", ""),
        "link": "./#/student/ann/" + aid, "tag": "ann-" + aid,
        "createdAt": now_iso(),
    }
    # إشعار الجوال لا يعرض الصورة، فننبّه إلى وجودها في النص
    extra = (["📷 مع صورة" if (n["imgN"] or 0) <= 1 else f"📷 مع {ar_num(n['imgN'])} صور"] if img else []) + (["🎙️ رسالة صوتية"] if n["hasVoice"] else []) + (["📊 استطلاع"] if n["poll"] else [])
    # إشعار الجوال لا يعرض الصورة ولا الصوت، فننبّه إلى وجودهما في النص
    pn_ = {**n, "body": n["body"] + "\n" + "، ".join(extra) + "، افتح الإعلان."} if extra else n
    t = a.get("target") or {"type": "all"}
    paths, stats = [], {"sent": 0, "failed": 0, "removed": 0}
    if t.get("type") == "student" and t.get("studentId"):
        pn = t["studentId"]
        r = db.collection("roster").document(pn).collection("notifs").document("ann-" + aid)
        r.set({**n, "studentId": pn})
        paths.append(r.path)
        stats = push(tokens_for(students=[pn]), pn_)
    else:
        classes = ["all"] if t.get("type") != "classes" else (t.get("classIds") or [])
        for cid in classes:
            r = db.collection("notifs").document(f"ann-{aid}-{cid}")
            r.set({**n, "classId": cid})
            paths.append(r.path)
            stats = add(stats, push(tokens_for(class_id=cid), pn_))
    ref.update({"status": "sent", "sentAt": n["createdAt"], "notifPaths": paths, "push": stats})
    return stats


def resend_announcement(aid: str, students: list[str]) -> dict:
    a = db.collection("announcements").document(aid).get()
    if not a.exists:
        raise HTTPException(404, "الإعلان غير موجود.")
    a = a.to_dict()
    n = {"title": "📢 تذكير: " + (a.get("title") or "إعلان من معلمك") + (" 📷" if a.get("hasImage") else ""), "body": a.get("body", ""),
         "link": "./#/student/ann/" + aid, "tag": "ann-" + aid}
    return push(tokens_for(students=students), n) if students else {"sent": 0, "failed": 0, "removed": 0}


# ------------------------------------------------------------ تذكيرات الواجبات
def students_of(class_id: str) -> list[str]:
    q = db.collection("roster") if class_id in (None, "", "all") else where(db.collection("roster"), "classId", "==", class_id)
    return [d.id for d in q.stream()]


def task_students(t: dict) -> list[str]:
    """طلاب الواجب: كل الصفوف، أو صف، أو صفوف وطلاب بأسمائهم، مع استثناء من حُذف عنهم."""
    cid = t.get("classId") or "all"
    ex_c, ex_s = set(t.get("exClasses") or []), set(t.get("exStudents") or [])
    classes = ["all"] if cid == "all" else (t.get("classIds") or []) if cid == "custom" else [cid]
    solo = set(t.get("studentIds") or []) if cid == "custom" else set()
    out = []
    for d in db.collection("roster").stream():
        c = (d.to_dict() or {}).get("classId")
        if d.id in ex_s:
            continue
        if d.id in solo or (c not in ex_c and ("all" in classes or c in classes)):
            out.append(d.id)
    return out


def simple_target(t: dict) -> bool:
    return (t.get("classId") or "all") != "custom" and not t.get("exClasses") and not t.get("exStudents")


def submitted(pn: str, task_id: str) -> bool:
    subs = db.collection("roster").document(pn).collection("subs")
    return any(True for _ in where(subs, "taskId", "==", task_id).limit(1).stream())


def day_label(due: str) -> str:
    try:
        d = dt.date.fromisoformat(due)
        return f"{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]}".translate(AR_DIGITS)
    except Exception:
        return due


def notify_cfg() -> dict:
    c = db.collection("settings").document("notify").get()
    return c.to_dict() if c.exists else {}


def run_task_starts() -> list[dict]:
    """الواجبات المجدولة: إشعار الطلاب عند حلول وقت بدايتها، مرة واحدة."""
    now, done = now_iso(), []
    for d in where(db.collection("tasks"), "startPending", "==", True).stream():
        t = d.to_dict()
        if (t.get("startAt") or "9999") > now:
            continue
        title = t.get("title") or "واجب"
        end = t.get("due")
        n = {"type": "task", "taskId": d.id, "title": f"واجب جديد: {title}",
             "body": f"بدأ الآن واجب «{title}»" + (f"، والتسليم حتى {day_label(end)}" if end else "") + ".",
             "link": "./#/student/task/" + d.id, "tag": "task-" + d.id, "createdAt": now_iso()}
        stats = {"sent": 0, "failed": 0, "removed": 0}
        try:
            if simple_target(t):
                cid = t.get("classId") or "all"
                db.collection("notifs").document(f"start-{d.id}").set({**n, "classId": cid})
                stats = push(tokens_for(class_id=cid), n)
            else:
                pns = task_students(t)
                for pn in pns:
                    db.collection("roster").document(pn).collection("notifs").document(f"start-{d.id}").set({**n, "studentId": pn})
                if pns:
                    stats = push(tokens_for(students=pns), n)
        except Exception as e:
            stats = {"error": str(e)[:200]}
        d.reference.update({"startPending": False, "startSent": {"at": now_iso(), **stats}})
        done.append({"task": d.id, **stats})
    return done


def run_reminders(local: dt.datetime, cfg: dict | None = None) -> list[dict]:
    """تذكير مساء اليوم السابق لموعد التسليم، في الوقت الذي يضبطه المعلم."""
    cfg = notify_cfg() if cfg is None else cfg
    eve = cfg.get("eveTime", "19:00")
    if local.strftime("%H:%M") < eve:
        return []
    tomorrow = (local.date() + dt.timedelta(days=1)).isoformat()
    done = []
    for d in where(db.collection("tasks"), "remindEve", "==", True).stream():
        t = d.to_dict()
        if t.get("startPending") or t.get("due") != tomorrow or (t.get("remindSent") or {}).get("eve") == t.get("due"):
            continue
        cid = t.get("classId") or "all"
        title = t.get("title") or "واجب"
        link = "./#/student/task/" + d.id
        stats = {"sent": 0, "failed": 0, "removed": 0}
        if t.get("remindTarget") == "all" and simple_target(t):
            n = {"type": "remind", "taskId": d.id, "title": f"⏰ تذكير: واجب «{title}» غداً",
                 "body": f"موعد التسليم {day_label(t['due'])}. لا تؤجّل، وتدرّب قبل التسجيل.",
                 "link": link, "tag": "remind-" + d.id, "createdAt": now_iso(), "classId": cid}
            db.collection("notifs").document(f"remind-{d.id}").set(n)
            stats = push(tokens_for(class_id=cid), n)
            count = len(students_of(cid))
        else:
            everyone = t.get("remindTarget") == "all"
            pending = [pn for pn in (students_of(cid) if simple_target(t) else task_students(t)) if everyone or not submitted(pn, d.id)]
            n = {"type": "remind", "taskId": d.id, "title": f"⏰ تذكير: واجب «{title}» غداً",
                 "body": f"{'موعد التسليم' if everyone else 'لم تسلّمه بعد. موعد التسليم'} {day_label(t['due'])}، فلا تؤجّل.",
                 "link": link, "tag": "remind-" + d.id, "createdAt": now_iso()}
            for pn in pending:
                db.collection("roster").document(pn).collection("notifs").document(f"remind-{d.id}").set({**n, "studentId": pn})
            if pending:
                stats = push(tokens_for(students=pending), n)
            count = len(pending)
        d.reference.update({"remindSent": {"eve": t["due"], "at": now_iso(), "students": count, **stats}})
        done.append({"task": d.id, "students": count, **stats})
    return done


# ------------------------------------------------------------ حافظ على سلسلتك
def active_days(pn: str, since: str) -> set[str]:
    days = set()
    for d in where(db.collection("roster").document(pn).collection("activity"), "d", ">=", since).stream():
        days.add(d.get("d"))
    return days


def run_streaks(local: dt.datetime, cfg: dict) -> dict | None:
    """مرة يومياً في الساعة التي يختارها المعلم: يحسب سلسلة كل طالب، ويذكّر من له يومان فأكثر ولم ينشط اليوم."""
    at = cfg.get("streakTime", "12:00")
    today = local.date().isoformat()
    state_ref = db.collection("settings").document("streak")
    state = state_ref.get()
    if at == "off" or local.strftime("%H:%M") < at or (state.exists and state.to_dict().get("day") == today):
        return None
    yesterday = (local.date() - dt.timedelta(days=1)).isoformat()
    since = (local.date() - dt.timedelta(days=60)).isoformat()
    reminded = []
    for st in db.collection("roster").stream():
        pn = st.id
        days = active_days(pn, since)
        # أيام التسليمات تُحسب أيضاً (ومنها ما سبق سجل النشاط)
        for sub in st.reference.collection("subs").stream():
            c = sub.get("createdAt")
            try:
                days.add(dt.datetime.fromisoformat(str(c).replace("Z", "+00:00")).astimezone(TZ).date().isoformat())
            except Exception:
                pass
        n, d = 0, (local.date() if today in days else local.date() - dt.timedelta(days=1))
        while d.isoformat() in days:
            n += 1
            d -= dt.timedelta(days=1)
        st.reference.update({"streak": {"days": n, "on": today if today in days else yesterday, "at": now_iso()}})
        if today not in days and n >= 2:
            reminded.append((pn, n))
    stats = {"sent": 0, "failed": 0, "removed": 0}
    for pn, n in reminded:
        unit = "يومان" if n == 2 else f"{n} أيام".translate(AR_DIGITS) if n <= 10 else f"{n} يوماً".translate(AR_DIGITS)
        nt = {"type": "streak", "title": "🔥 حافظ على سلسلتك",
              "body": f"لديك {unit} متتالية مع القرآن. سمّع أو تدرّب دقيقة واحدة اليوم حتى لا تنقطع!",
              "link": "./#/student/practice", "tag": "streak-" + today, "createdAt": now_iso(), "studentId": pn}
        db.collection("roster").document(pn).collection("notifs").document("streak-" + today).set(nt)
        stats = add(stats, push(tokens_for(students=[pn]), nt, kind="streak"))
    state_ref.set({"day": today, "reminded": len(reminded), **stats, "at": now_iso()})
    return {"reminded": len(reminded), **stats}


# ------------------------------------------------------------ لوحة الشرف
def num(v) -> str:
    v = round(float(v or 0), 1)
    return (str(int(v)) if v == int(v) else str(v).replace(".", "٫")).translate(AR_DIGITS)


def run_board(local: dt.datetime, cfg: dict) -> dict | None:
    """مرة يومياً: يقارن ترتيب اليوم بترتيب الأمس، ويرسل لكل طالب إشعاراً واحداً على الأكثر بأهم تقدّم له."""
    at = cfg.get("boardTime", "20:30")
    today = local.date().isoformat()
    snap_ref = db.collection("settings").document("boardSnap")
    snap = snap_ref.get()
    snap = snap.to_dict() if snap.exists else {}
    if at == "off" or local.strftime("%H:%M") < at or snap.get("day") == today:
        return None
    board = db.collection("leaderboard").document("main").get()
    board = board.to_dict() if board.exists else {}
    month = board.get("month") or {}
    ym = month.get("ym")
    classes = [c.get("id") for c in (month.get("classes") or []) if (c.get("score") or 0) > 0]
    class_pos = {cid: i + 1 for i, cid in enumerate(classes)}
    roster = list(db.collection("roster").stream())
    cur = {}
    for st in roster:
        r = ((st.to_dict() or {}).get("rank") or {}).get("month") or {}
        cur[st.id] = {"cls": r.get("cls"), "stage": r.get("stage"), "points": r.get("points", 0), "classId": st.get("classId")}
    new_snap = {"day": today, "ym": ym, "students": {k: {"cls": v["cls"], "stage": v["stage"]} for k, v in cur.items()}, "classes": class_pos, "at": now_iso()}
    # شهر جديد أو أول تشغيل: نحفظ الترتيب فقط، حتى لا يصل للجميع «دخلت الخمسة الأوائل» في أول يوم
    if not ym or snap.get("ym") != ym:
        snap_ref.set(new_snap)
        return {"baseline": True}
    prev, prev_cls = snap.get("students") or {}, snap.get("classes") or {}
    improved = {cid: p for cid, p in class_pos.items() if p < (prev_cls.get(cid) or 99)}
    sent = []
    for pn, c in cur.items():
        p = prev.get(pn) or {}
        was = lambda k, top: (p.get(k) or 99) <= top
        n = None
        if c["stage"] == 1 and not was("stage", 1):
            n = ("👑 أنت الآن شيخ المرحلة!", f"تصدّرت كل صفوف المرحلة هذا الشهر بـ{num(c['points'])} نقطة. حافظ على مكانك!")
        elif c["cls"] == 1 and not was("cls", 1):
            n = ("🏆 أنت الآن قارئ الصف!", f"المركز الأول في صفك هذا الشهر بـ{num(c['points'])} نقطة. واصل يا بطل!")
        elif c["stage"] and c["stage"] <= 5 and not was("stage", 5):
            n = ("🌟 دخلت الخمسة الأوائل على المرحلة", f"أنت في المركز {num(c['stage'])} على المرحلة كلها هذا الشهر. خطوة نحو القمة!")
        elif c["cls"] and c["cls"] <= 5 and not was("cls", 5):
            n = ("🎉 دخلت الخمسة الأوائل في صفك", f"أنت في المركز {num(c['cls'])} في صفك هذا الشهر. واصل لتصل إلى الأول!")
        elif c["classId"] in improved:
            pos = improved[c["classId"]]
            n = ("🏁 صفك يتصدّر تحدي الصفوف!" if pos == 1 else "🏁 صفك تقدّم في تحدي الصفوف",
                 "كل واجب منك يرفع صفك، فحافظوا على الصدارة!" if pos == 1 else f"صعد صفك إلى المركز {num(pos)} هذا الشهر. كل واجب منك يرفعه أكثر!")
        if n:
            sent.append((pn, n))
    stats = {"sent": 0, "failed": 0, "removed": 0}
    toks = {}
    for t in tokens_for(students=[pn for pn, _ in sent]) if sent else []:
        toks.setdefault(t.get("studentId"), []).append(t)
    for pn, (title, body) in sent:
        nt = {"type": "board", "title": title, "body": body, "link": "./#/student/honor", "tag": "board-" + today, "createdAt": now_iso(), "studentId": pn}
        db.collection("roster").document(pn).collection("notifs").document("board-" + today).set(nt)
        if toks.get(pn):
            stats = add(stats, push(toks[pn], nt, kind="board"))
    snap_ref.set(new_snap)
    return {"notified": len(sent), **stats}


# ------------------------------------------------------------ إشعارات المعلم
QUIET = (os.environ.get("QUIET_FROM", "22:00"), os.environ.get("QUIET_TO", "06:00"))
AI_INSTANCE = (float(os.environ.get("AI_VCPU", "2")), float(os.environ.get("AI_GIB", "8")))
DB_QUOTA = 1024 ** 3


def quiet(local: dt.datetime) -> bool:
    t = local.strftime("%H:%M")
    a, b = QUIET
    return (t >= a or t < b) if a > b else (a <= t < b)


def teacher_tokens() -> list:
    return list(where(db.collection("pushTokens"), "role", "==", "teacher").stream())


def to_teachers(title: str, body: str, tag: str, link: str = "./#/teacher") -> dict:
    toks = teacher_tokens()
    return push(toks, {"title": title, "body": body, "tag": tag, "link": link}, defer=False) if toks else {"sent": 0, "failed": 0, "removed": 0}


def run_teacher(local: dt.datetime) -> dict | None:
    """كل ساعة (خارج أوقات الهدوء): ملخّص التسليمات الجديدة، والإعادات التي وصلت، وتنبيهات الاستهلاك."""
    if quiet(local):
        return None
    st_ref = db.collection("settings").document("teacherDigest")
    st = st_ref.get()
    st = st.to_dict() if st.exists else {}
    now = now_iso()
    last = st.get("lastAt")
    if last and (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(last.replace("Z", "+00:00"))) < dt.timedelta(minutes=55):
        return None
    out = {"subs": 0, "retakes": 0}
    if last:
        by_class, retakes, feedbacks, fbmsgs, total = {}, [], [], [], 0
        names = {}
        for r in db.collection("roster").stream():
            names[r.id] = (r.get("name"), r.get("classId"))
            for sub in where(r.reference.collection("subs"), "createdAt", ">", last).stream():
                x = sub.to_dict()
                if x.get("teacher"):
                    continue
                total += 1
                cname = x.get("className") or ""
                by_class[cname] = by_class.get(cname, 0) + 1
                if x.get("retakeId"):
                    retakes.append(x)
            for fb in where(r.reference.collection("feedback"), "createdAt", ">", last).stream():
                fx = fb.to_dict()
                if not fx.get("notified") and not fx.get("seen"):
                    feedbacks.append((fx, fb.reference))
            for fb in where(r.reference.collection("feedback"), "lastAt", ">", last).stream():
                fx = fb.to_dict()  # ردود الطلاب في المحادثات التي لم يصل تنبيهها (أوقات الهدوء)
                if fx.get("lastFrom") == "s" and (fx.get("nAt") or "") < (fx.get("lastAt") or "") and (fx.get("tSeenAt") or "") < (fx.get("lastAt") or ""):
                    fbmsgs.append((fx, fb.reference))
        if total:
            word = "تسليم جديد" if total == 1 else "تسليمان جديدان" if total == 2 else f"{num(total)} تسليمات جديدة" if total <= 10 else f"{num(total)} تسليماً جديداً"
            detail = " · ".join(f"{k or 'بلا صف'}: {num(v)}" for k, v in sorted(by_class.items()))
            to_teachers(f"📥 {'وصلت' if 3 <= total <= 10 else 'وصل'} {word} بانتظار تقييمك", detail, "digest-" + now[:13], "./#/teacher")
        for x in retakes[:10]:
            rng = f"{x.get('taskTitle') or ''}".strip()
            to_teachers("🔁 وصلت إعادة طلبتها", f"أعاد {x.get('studentName') or 'طالب'} تسميع «{rng}» كما طلبت. استمع وقيّم.", "retake-" + str(x.get("retakeId")))
        for fx, ref in feedbacks[:10]:  # ملاحظات وصلت في أوقات الهدوء أو تعذّر تنبيهها فوراً
            feedback_push(fx, ref)
        for fx, ref in fbmsgs[:10]:
            fbmsg_push(fx, ref)
        try:  # تسجيلات تحديات ومباريات تنتظر التقييم ولم يصل تنبيهها (أوقات الهدوء أو تعذّر)
            for x, ref, side, kind in pending_reviews()[:10]:
                review_push(x, ref, side, kind)
        except Exception as e:
            print("review digest:", str(e)[:200])
        out = {"subs": total, "retakes": len(retakes), "feedback": len(feedbacks)}
    # تنبيهات الاستهلاك: مرة واحدة لكل عتبة
    alerts = st.get("alerts") or {}
    try:
        ym = local.strftime("%Y-%m")
        u = db.collection("usage").document("ai-" + ym).get()
        if u.exists:
            d = u.to_dict()
            free = min(180000 / AI_INSTANCE[0], 360000 / AI_INSTANCE[1])
            pct = ((d.get("billed_seconds") or 0) + (d.get("startup_seconds") or 0)) / free
            lvl = 90 if pct >= 0.9 else 70 if pct >= 0.7 else 0
            if lvl and alerts.get("ai-" + ym, 0) < lvl:
                to_teachers(f"⚠️ خادم التجويد: استُهلك {num(round(pct * 100))}٪ من الحصة المجانية",
                            "تفاصيل الاستهلاك في لوحة المعلم ← الإعدادات. لإيقاف التحليل مؤقتاً اجعل أقصى عدد للنسخ صفراً في Cloud Run.", "usage-ai")
                alerts["ai-" + ym] = lvl
        if alerts.get("dbDay") != local.date().isoformat():  # المساحة: فحص واحد يومياً
            alerts["dbDay"] = local.date().isoformat()
            total, students = 200 * 1024, 0
            for r in db.collection("roster").stream():
                students += 1
                for sub in r.reference.collection("subs").stream():
                    x = sub.to_dict()
                    total += len(str(x)) + 300 + (x.get("audioBytes") or (int((x.get("duration") or 30) * 3400) if x.get("hasAudio") else 0))
            total += students * 1500
            for im in db.collection("annImages").stream():
                total += len(im.to_dict().get("b64") or "") + 200
            pct = total / DB_QUOTA
            lvl = 90 if pct >= 0.9 else 70 if pct >= 0.7 else 0
            if lvl > alerts.get("db", 0):
                to_teachers(f"⚠️ مساحة قاعدة البيانات: {num(round(pct * 100))}٪ من ١ GB",
                            "احذف التسجيلات القديمة من لوحة المعلم ← الإعدادات ← مساحة قاعدة البيانات. تبقى الدرجات كما هي.", "usage-db")
            alerts["db"] = lvl  # إن نزلت المساحة بعد التنظيف يعود التنبيه للعمل
    except Exception as e:
        out["usageError"] = str(e)[:200]
    st_ref.set({"lastAt": now, "alerts": alerts, **out})
    return out


# ------------------------------------------------------------ الواجهات
class SendReq(BaseModel):
    notif: str
    student: str | None = None  # تنبيه خاص بطالب واحد (roster/{student}/notifs/{notif})


class BatchReq(BaseModel):
    items: list[dict]  # [{"notif": id, "student": pn}] تنبيهات خاصة بطلاب (مثل نتائج الشهر)


class FeedbackReq(BaseModel):
    student: str
    feedback: str


class FbMsgReq(BaseModel):
    student: str
    feedback: str
    msg: str


class ReviewReq(BaseModel):
    kind: str  # ch | m
    id: str
    tid: str = ""
    side: str  # ra | rb


class LateReq(BaseModel):
    student: str
    task: str


class OnlineReq(BaseModel):
    student: str


FB_KINDS = {"comment": "💬 تعليق", "complaint": "⚠️ شكوى", "suggest": "💡 اقتراح", "note": "📝 ملاحظة"}


WHY_SHORT = {"ios-app": "آيفون (التطبيق المثبّت)", "no-sr": "متصفح لا يدعم التعرف", "sr-blocked": "إذن التعرف مرفوض",
             "sr-broken": "خدمة التعرف في جواله لا تعمل", "quiet": "صوت ضعيف أو لم يقرأ", "unknown-dev": "جهاز لم يُضبط بعد",
             "silent": "التعرف لم يلتقط كلامه"}


def review_push(doc: dict, ref, side: str, kind: str) -> dict:
    """تنبيه المعلم بتسجيل ينتظر تقييمه (تحدٍّ أو مباراة)، مرة واحدة لكل تسجيل."""
    r = doc.get(side) or {}
    who = doc.get("a" if side == "ra" else "b") or {}
    vs = doc.get("b" if side == "ra" else "a") or {}
    why = WHY_SHORT.get(r.get("why") or "", "")
    what = "تحدٍّ" if kind == "ch" else "مباراة"
    out = to_teachers(f"🎧 تسجيل بانتظار تقييمك: {who.get('name') or 'طالب'}",
                      f"في {what} مع {vs.get('name') or '—'}: لم يتعرف جهازه على كلامه{f' ({why})' if why else ''}. استمع وضع نسبته.",
                      f"rev-{ref.id}-{side}", "./#/teacher/review")
    ref.update({f"{side}.nT": True})
    return out


def feedback_push(x: dict, ref) -> dict:
    kind = FB_KINDS.get(x.get("kind"), "💬 ملاحظة")
    text = (x.get("text") or "").strip().replace("\n", " ")
    who = x.get("name") or "طالب"
    cls = f" ({x['className']})" if x.get("className") else ""
    r = to_teachers(f"{kind} جديد من {who}{cls}" if x.get("kind") in ("comment", "suggest") else f"{kind} جديدة من {who}{cls}",
                    text[:140] + ("…" if len(text) > 140 else ""), "fb-" + ref.id, fb_link(ref))
    ref.update({"notified": True})
    return r


def fb_link(ref) -> str:
    return f"./#/teacher/feedback/{ref.parent.parent.id}~{ref.id}"


def fbmsg_push(x: dict, ref) -> dict:
    """رسالة جديدة من الطالب في محادثة ملاحظة: تنبيه المعلم مرة لكل «آخر رسالة»."""
    who = x.get("name") or "طالب"
    cls = f" ({x['className']})" if x.get("className") else ""
    text = (x.get("lastText") or "").strip().replace("\n", " ")
    r = to_teachers(f"💬 ردّ {who}{cls} في المحادثة", text[:140] + ("…" if len(text) > 140 else ""), "fb-" + ref.id, fb_link(ref))
    ref.update({"nAt": x.get("lastAt") or ""})
    return r


class KhatmaReq(BaseModel):
    id: str


class ChallengeReq(BaseModel):
    id: str
    event: str  # new | done


def _ch_winner(c: dict):
    a, b = c.get("ra"), c.get("rb")
    if not (a and b):
        return None
    if a.get("p") != b.get("p"):
        return c["a"]["pn"] if a.get("p", 0) > b.get("p", 0) else c["b"]["pn"]
    if (a.get("wpm") or 0) != (b.get("wpm") or 0):
        return c["a"]["pn"] if (a.get("wpm") or 0) > (b.get("wpm") or 0) else c["b"]["pn"]
    return "tie"


def _student_notif(pn: str, nid: str, n: dict) -> dict:
    db.collection("roster").document(pn).collection("notifs").document(nid).set({**n, "studentId": pn, "createdAt": now_iso()})
    return push(tokens_for(students=[pn]), n, kind="challenge")


# ------------------------------------------------------------ تحليل التجويد على الخادم
_WORDS = None


def ayah_words(surah: int, ayah: int) -> int:
    global _WORDS
    if _WORDS is None:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ayah_words.json"), encoding="utf-8") as f:
            _WORDS = json.load(f)
    return _WORDS[surah - 1][ayah - 1]


def compact_ai(res: dict, surah: int, frm: int, to: int) -> dict:
    """الصيغة المختصرة نفسها التي يحفظها الموقع (compact في tajweed-ai.js)."""
    offset, gi = {}, 0
    for a in range(frm, to + 1):
        offset[a] = gi
        gi += ayah_words(surah, a)
    errors = []
    for ay in res.get("ayat") or []:
        base = offset.get(ay.get("ayah"))
        if base is None:
            continue
        for e in ay.get("errors") or []:
            if e.get("rule") == "madd_arid" and str(e.get("got_len")) in ("2", "4", "6"):
                continue
            errors.append({"i": base + int(e.get("w") or 0), "r": e.get("rule"), "t": e.get("type"), "op": e.get("op"),
                           "el": e.get("exp_len"), "gl": e.get("got_len")})
    summ = res.get("summary") or {}
    return {"at": now_iso(), "acc": summ.get("phoneme_accuracy"), "skipped": summ.get("skipped_ayat") or [],
            "errors": errors[:300], "took": res.get("took"), "by": "server"}


def sub_audio(sref) -> tuple[bytes, str] | None:
    m = sref.collection("audio").document("main").get()
    if not m.exists:
        return None
    d = m.to_dict()
    b64 = d.get("b64") or ""
    for k in range(1, int(d.get("parts") or 1)):
        p = sref.collection("audio").document(f"p{k}").get()
        b64 += (p.to_dict() or {}).get("b64", "") if p.exists else ""
    if not b64:
        return None
    return base64.b64decode(b64), d.get("mime") or "audio/webm"


def call_tajweed(audio: bytes, mime: str, surah: int, frm: int, to: int) -> dict:
    import requests
    ext = "mp4" if "mp4" in mime else "webm"
    data = {"surah": surah, "start": frm, "end": to, "wait": "true", **MADD}
    for attempt in range(6):  # عند الازدحام (429/503) ننتظر ونعيد
        r = requests.post(TAJWEED_URL + "/analyze", files={"file": ("recitation." + ext, audio, mime)}, data=data,
                          headers={"X-Internal-Secret": AI_SECRET}, timeout=600)
        if r.status_code in (429, 503) and attempt < 5:
            time.sleep(10 + attempt * 10)
            continue
        break
    j = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code != 200 or j.get("status") != "done":
        raise RuntimeError(f"tajweed {r.status_code}: {str(j.get('detail') or j)[:200]}")
    return j["result"]


def ai_one(pn: str, sid: str, force: bool = False) -> dict:
    """يحلّل تسليماً واحداً إن لم يُحلَّل بعد، ويحفظ النتيجة، ويُشعر الطالب."""
    qref = db.collection("aiq").document(f"{pn}__{sid}")
    sref = db.collection("roster").document(pn).collection("subs").document(sid)
    snap = sref.get()
    if not snap.exists:
        qref.set({"status": "gone", "doneAt": now_iso()}, merge=True)
        return {"skip": "gone"}
    x = snap.to_dict()
    if x.get("ai") or x.get("teacher"):
        qref.set({"status": "done", "doneAt": now_iso()}, merge=True)
        return {"skip": "done"}
    q = (qref.get().to_dict() or {})
    if not force and q.get("running") and time.time() - _ts(q.get("at") or x.get("createdAt")) < AI_GRACE:
        return {"skip": "student-device"}
    if q.get("status") == "busy" and time.time() - _ts(q.get("busyAt")) < 900:
        return {"skip": "busy"}  # خادم آخر يحلّله الآن
    qref.set({"pn": pn, "sid": sid, "status": "busy", "busyAt": now_iso()}, merge=True)
    try:
        au = sub_audio(sref)
        if not au:
            sref.update({"aiFail": True})
            qref.set({"status": "failed", "error": "no-audio"}, merge=True)
            return {"skip": "no-audio"}
        res = call_tajweed(au[0], au[1], int(x["surah"]), int(x["from"]), int(x["to"]))
        if sref.get().to_dict().get("ai"):  # أكمله جهاز الطالب في أثناء ذلك
            qref.set({"status": "done", "doneAt": now_iso()}, merge=True)
            return {"skip": "done"}
        sref.update({"ai": compact_ai(res, int(x["surah"]), int(x["from"]), int(x["to"])), "aiFail": False})
        qref.set({"status": "done", "doneAt": now_iso()}, merge=True)
        title = x.get("taskTitle") or "واجبك"
        n = {"type": "grade", "subId": sid, "title": "⭐ اكتمل تحليل تسميعك ورُصدت درجتك",
             "body": f"اكتمل تحليل تجويد «{title}» ورُصدت درجتك مبدئياً. سيطّلع عليها معلمك قريباً ويتأكد منها، وتصلك رسالة أخرى بتأكيد الدرجة.",
             "link": f"./#/student/grade/{sid}", "tag": "grade-" + sid}
        _student_notif(pn, "ai-" + sid, n)
        return {"ok": sid}
    except Exception as e:
        tries = int(q.get("tries") or 0) + 1
        qref.set({"status": "failed" if tries >= AI_TRIES else "queued", "tries": tries, "error": str(e)[:300]}, merge=True)
        if tries >= AI_TRIES:
            sref.update({"aiFail": True})
        return {"error": str(e)[:200]}


def _ts(iso: str | None) -> float:
    try:
        return dt.datetime.fromisoformat((iso or "").replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


def run_ai_queue(budget: float = 150) -> list:
    """ما فات من تحليل التجويد: يحلّل الطابور واحداً بعد الآخر ضمن مهلة الطلب."""
    if not AI_SECRET:
        return []
    t0, out = time.time(), []
    for d in where(db.collection("aiq"), "status", "==", "queued").limit(40).stream():
        if time.time() - t0 > budget:
            break
        q = d.to_dict()
        if q.get("pn") and q.get("sid"):
            out.append(ai_one(q["pn"], q["sid"]))
    return out


class AiReq(BaseModel):
    student: str
    sub: str


class AnnReq(BaseModel):
    ann: str
    resend: list[str] | None = None  # إعادة الإشعار لهؤلاء الطلاب فقط (من لم يقرأ)


@app.get("/")
@app.get("/health")
def health():
    return {"ok": True, "project": PROJECT, "cron": bool(CRON_SECRET)}


@app.post("/send")
def send(req: SendReq, authorization: str | None = Header(None)):
    teacher_uid(authorization)
    ref = notif_ref(req.notif, req.student)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "التنبيه غير موجود.")
    n = snap.to_dict()
    if n.get("pushedAt"):
        return {"sent": 0, "failed": 0, "removed": 0, "already": True}
    docs = tokens_for(students=[req.student]) if req.student else tokens_for(class_id=n.get("classId", "all"))
    r = push(docs, n) if docs else {"sent": 0, "failed": 0, "removed": 0}
    ref.update({"pushedAt": firestore.SERVER_TIMESTAMP, "push": r})
    return r


@app.post("/send-batch")
def send_batch(req: BatchReq, authorization: str | None = Header(None)):
    teacher_uid(authorization)
    items = [i for i in req.items if i.get("notif") and i.get("student")][:1000]
    toks = {}
    for t in tokens_for(students=[i["student"] for i in items]) if items else []:
        toks.setdefault(t.get("studentId"), []).append(t)
    stats = {"sent": 0, "failed": 0, "removed": 0}
    for i in items:
        ref = notif_ref(i["notif"], i["student"])
        snap = ref.get()
        if not snap.exists or snap.to_dict().get("pushedAt"):
            continue
        r = push(toks.get(i["student"], []), snap.to_dict()) if toks.get(i["student"]) else {"sent": 0, "failed": 0, "removed": 0}
        ref.update({"pushedAt": firestore.SERVER_TIMESTAMP, "push": r})
        stats = add(stats, r)
    return stats


@app.post("/khatma")
def khatma(req: KhatmaReq, authorization: str | None = Header(None)):
    """يُستدعى عند اكتمال ختمة: يتحقق من الاكتمال فعلاً، ثم ينبّه الصف مرة واحدة."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        auth.verify_id_token(authorization[7:])
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    ref = db.collection("khatmas").document(req.id)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "الختمة غير موجودة.")
    k = snap.to_dict()
    if k.get("nDone") or not k.get("total") or len(k.get("done") or {}) < k["total"]:
        return {"sent": 0}
    ref.update({"nDone": True})
    cid = k.get("classId") or "all"
    people = {(v or {}).get("pn") for v in (k.get("done") or {}).values() if isinstance(v, dict)}
    n = {"type": "khatma", "khId": req.id, "title": "📿 اكتملت ختمة صفكم!",
         "body": f"{k.get('label') or 'الختمة'}: أتممتم {num(k['total'])} آية بفضل الله، بمشاركة {num(len(people))} طالباً. +٥ نقاط لكل من أسهم 🎉",
         "link": "./#/student/khatma/" + req.id, "tag": "kh-" + req.id, "createdAt": now_iso()}
    db.collection("notifs").document(f"kh-{req.id}").set({**n, "classId": cid})
    return push(tokens_for(class_id=cid), n)


@app.post("/challenge")
def challenge(req: ChallengeReq, authorization: str | None = Header(None)):
    """يتحقق أن المرسل طرف في التحدي، ثم يرسل الإشعار المناسب مرة واحدة فقط."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    ref = db.collection("challenges").document(req.id)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "التحدي غير موجود.")
    c = snap.to_dict()
    uids = [(db.collection("roster").document(p).get().to_dict() or {}).get("uid") for p in c.get("pns", [])]
    if uid not in uids:
        raise HTTPException(403, "غير مسموح.")
    rng = c.get("label") or ""
    link = "./#/student/challenge/" + req.id
    if req.event == "new" and not c.get("nNew"):
        ref.update({"nNew": True})
        return _student_notif(c["b"]["pn"], "ch-" + req.id, {"type": "challenge", "chId": req.id, "title": "⚔️ تحدٍّ جديد",
                              "body": f"{c['a']['name']} يتحداك في {rng}. لديك ٤٨ ساعة، ولكلٍّ منكما محاولة واحدة.", "link": link, "tag": "ch-" + req.id})
    if req.event == "done" and not c.get("nDone"):
        w = _ch_winner(c)
        if not w:
            return {"sent": 0}
        ref.update({"nDone": True})
        out = {"sent": 0}
        for me, other, mine, theirs in ((c["a"], c["b"], c.get("ra"), c.get("rb")), (c["b"], c["a"], c.get("rb"), c.get("ra"))):
            score = f"دقتك {num(mine.get('p', 0))}٪ ودقة {other['name']} {num(theirs.get('p', 0))}٪."
            title = "🤝 تعادل في التحدي" if w == "tie" else "🏆 فزت بالتحدي!" if w == me["pn"] else "⚔️ انتهى التحدي"
            body = f"{score} {'+٢ نقطة لكلٍّ منكما.' if w == 'tie' else '+٣ نقاط في لوحة الشرف. ما شاء الله!' if w == me['pn'] else '+١ نقطة على مشاركتك، وفي التحدي القادم تفوز بإذن الله.'}"
            r = _student_notif(me["pn"], "chd-" + req.id, {"type": "challenge", "chId": req.id, "title": title, "body": body, "link": link, "tag": "chd-" + req.id})
            out["sent"] += r.get("sent", 0)
        return out
    return {"sent": 0, "already": True}


@app.post("/feedback")
def feedback(req: FeedbackReq, authorization: str | None = Header(None)):
    """يتحقق أن المرسل هو صاحب الملاحظة نفسه، ثم يرسل تنبيهها للمعلم مرة واحدة فقط."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    r = db.collection("roster").document(req.student).get()
    if not r.exists or r.to_dict().get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    ref = r.reference.collection("feedback").document(req.feedback)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "الملاحظة غير موجودة.")
    x = snap.to_dict()
    if x.get("notified"):
        return {"sent": 0, "already": True}
    if quiet(dt.datetime.now(TZ)):
        return {"sent": 0, "deferred": True}  # يرسلها ملخّص المعلم بعد الساعة ٦ صباحاً
    return feedback_push(x, ref)


@app.post("/fbmsg")
def fbmsg(req: FbMsgReq, authorization: str | None = Header(None)):
    """رسالة من الطالب في محادثة «رأيك يهمنا»: يتحقق أنه صاحبها، ثم ينبّه المعلم فوراً (وفي أوقات الهدوء يرسلها الملخّص)."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    r = db.collection("roster").document(req.student).get()
    if not r.exists or r.to_dict().get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    ref = r.reference.collection("feedback").document(req.feedback)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "المحادثة غير موجودة.")
    m = ref.collection("msgs").document(req.msg).get()
    if not m.exists or (m.to_dict() or {}).get("from") != "s":
        raise HTTPException(404, "الرسالة غير موجودة.")
    x = snap.to_dict()
    if x.get("lastFrom") != "s" or (x.get("nAt") or "") >= (x.get("lastAt") or ""):
        return {"sent": 0, "already": True}
    if quiet(dt.datetime.now(TZ)):
        return {"sent": 0, "deferred": True}
    return fbmsg_push(x, ref)


@app.post("/review")
def review(req: ReviewReq, authorization: str | None = Header(None)):
    """يتحقق أن المرسل هو صاحب التسجيل المعلّق، ثم ينبّه المعلم مرة واحدة (وفي أوقات الهدوء يرسله الملخّص لاحقاً)."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    if req.side not in ("ra", "rb") or req.kind not in ("ch", "m"):
        raise HTTPException(400, "طلب غير صالح.")
    ref = db.collection("challenges").document(req.id) if req.kind == "ch" else db.collection("tourneys").document(req.tid).collection("matches").document(req.id)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "غير موجود.")
    d = snap.to_dict()
    pn = (d.get("a" if req.side == "ra" else "b") or {}).get("pn")
    if not pn or (db.collection("roster").document(pn).get().to_dict() or {}).get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    r = d.get(req.side) or {}
    if not r.get("pend") or r.get("nT"):
        return {"sent": 0, "already": True}
    if quiet(dt.datetime.now(TZ)):
        return {"sent": 0, "deferred": True}
    return review_push(d, ref, req.side, req.kind)


def pending_reviews():
    """تسجيلات التحديات والمباريات المعلّقة التي لم يُنبَّه المعلم بها بعد."""
    out = []
    for side in ("ra", "rb"):
        for c in where(db.collection("challenges"), f"{side}.pend", "==", 1).stream():
            x = c.to_dict()
            if not (x.get(side) or {}).get("nT") and not x.get("cancel"):
                out.append((x, c.reference, side, "ch"))
    for t in where(db.collection("tourneys"), "status", "==", "running").stream():
        for m in t.reference.collection("matches").stream():
            x = m.to_dict()
            for side in ("ra", "rb"):
                r = x.get(side) or {}
                if r.get("pend") and not r.get("nT") and not x.get("done"):
                    out.append((x, m.reference, side, "m"))
    return out


@app.post("/late")
def late(req: LateReq, authorization: str | None = Header(None)):
    """طلب تسليم واجب بعد انتهاء موعده: يتحقق أن الطالب صاحب الطلب، وينبّه المعلم مرة واحدة."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    r = db.collection("roster").document(req.student).get()
    if not r.exists or r.to_dict().get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    ref = r.reference.collection("late").document(req.task)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "الطلب غير موجود.")
    x = snap.to_dict()
    if x.get("notified") or x.get("status") != "pending":
        return {"sent": 0, "already": True}
    who = x.get("name") or r.to_dict().get("name") or "طالب"
    if x.get("kind") == "redo":
        why = (x.get("reason") or "").strip()
        out = to_teachers(f"🔁 طلب إعادة تسميع من {who}", f"يطلب إعادة تسميع «{x.get('taskTitle') or 'واجب'}»" + (f": {why[:80]}" if why else "."), "redo-" + req.student + "-" + req.task, "./#/teacher/redo")
    else:
        out = to_teachers(f"⏰ طلب تسليم متأخر من {who}", f"يطلب السماح بتسليم «{x.get('taskTitle') or 'واجب'}» بعد انتهاء موعده.", "late-" + req.student + "-" + req.task, "./#/teacher/late")
    ref.update({"notified": True})
    return out


@app.post("/ai")
def ai(req: AiReq, authorization: str | None = Header(None)):
    """الطالب أرسل واجباً بلا تحليل تجويد: يحلّله الخادم الآن (حتى لو أُغلقت الصفحة) ويُشعره بالدرجة."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    r = db.collection("roster").document(req.student).get()
    if not r.exists or r.to_dict().get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    if not AI_SECRET:
        return {"skip": "not-configured"}
    return ai_one(req.student, req.sub, force=True)


@app.post("/announce")
def announce(req: AnnReq, authorization: str | None = Header(None)):
    teacher_uid(authorization)
    if req.resend is not None:
        return resend_announcement(req.ann, req.resend)
    return publish_announcement(req.ann)


# ---------------- المتابعة: طالب عليه واجبات دخل الآن، وملخّص الاستخدام الأسبوعي ----------------
def ar_num(n: int) -> str:
    return str(n).translate(AR_DIGITS)


def n_word(n: int, one: str, two: str, few: str, many: str) -> str:
    return one if n == 1 else two if n == 2 else f"{ar_num(n)} {few}" if 3 <= n % 100 <= 10 else f"{ar_num(n)} {many}"


def hour_label(h: int) -> str:
    a, b = h % 12 or 12, (h + 1) % 12 or 12
    p = "ليلاً" if h < 5 else "صباحاً" if h < 12 else "ظهراً" if h < 15 else "عصراً" if h < 18 else "مساءً"
    return f"{ar_num(a)}–{ar_num(b)} {p}"


def task_end(t: dict) -> str | None:
    return t.get("endAt") or (f"{t['due']}T23:59:59+03:00" if t.get("due") else None)


def in_task(t: dict, pn: str, cls: str) -> bool:
    if pn in (t.get("exStudents") or []):
        return False
    cid = t.get("classId") or "all"
    if cid == "custom" and pn in (t.get("studentIds") or []):
        return True
    if cls in (t.get("exClasses") or []):
        return False
    classes = ["all"] if cid == "all" else (t.get("classIds") or []) if cid == "custom" else [cid]
    return "all" in classes or cls in classes


def missing_tasks(pn: str, r: dict) -> list[dict]:
    """الواجبات التي لم يسمّعها: المفتوحة، والمنتهية هذا الشهر (كما في صفحة المتابعة)."""
    now = dt.datetime.now(dt.timezone.utc)
    ym = dt.datetime.now(TZ).strftime("%Y-%m")
    joined = r.get("accountAt") or r.get("createdAt") or ""
    done = {(x.to_dict() or {}).get("taskId") for x in db.collection("roster").document(pn).collection("subs").stream()}
    out = []
    for d in db.collection("tasks").stream():
        t = d.to_dict() or {}
        if d.id in done or not in_task(t, pn, r.get("classId") or "") or (t.get("createdAt") or "") < joined:
            continue
        if t.get("startAt") and dt.datetime.fromisoformat(t["startAt"].replace("Z", "+00:00")) > now:
            continue
        e = task_end(t)
        if e:
            end = dt.datetime.fromisoformat(e.replace("Z", "+00:00"))
            if end < now and end.astimezone(TZ).strftime("%Y-%m") != ym:
                continue
        out.append({"id": d.id, "title": t.get("title") or "واجب"})
    return out


@app.post("/online")
def online(req: OnlineReq, authorization: str | None = Header(None)):
    """دخل الطالب الموقع: إن كان عليه واجبات ناقصة نبّه المعلم، مرة واحدة في اليوم لكل طالب."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "سجّل الدخول.")
    try:
        uid = auth.verify_id_token(authorization[7:])["uid"]
    except Exception:
        raise HTTPException(401, "انتهت جلسة الدخول.")
    snap = db.collection("roster").document(req.student).get()
    r = snap.to_dict() if snap.exists else None
    if not r or r.get("uid") != uid:
        raise HTTPException(403, "غير مسموح.")
    local = dt.datetime.now(TZ)
    if quiet(local):
        return {"sent": 0, "quiet": True}
    today = local.strftime("%Y-%m-%d")
    st_ref = db.collection("settings").document("onlineAlerts")
    st = st_ref.get()
    st = st.to_dict() if st.exists else {}
    if st.get(req.student) == today:
        return {"sent": 0, "already": True}
    miss = missing_tasks(req.student, r)
    st_ref.set({req.student: today}, merge=True)
    if not miss:
        return {"sent": 0, "missing": 0}
    names = "، ".join(f"«{m['title']}»" for m in miss[:3]) + (f" و{ar_num(len(miss) - 3)} غيرها" if len(miss) > 3 else "")
    who = r.get("name") or "طالب"
    out = to_teachers(f"📲 {who} دخل الموقع الآن",
                      f"عليه {n_word(len(miss), 'واجب واحد', 'واجبان', 'واجبات', 'واجباً')} لم يسمّعها: {names}. افتح «👀 المتابعة» لتذكيره.",
                      "online-" + req.student, "./#/teacher/watch")
    return {**out, "missing": len(miss)}


def run_round_end(local: dt.datetime) -> dict | None:
    """انتهى العداد الذي حدده المعلم ولم تُعلن النتائج: نبّه المعلم ليفتح المقرأة (فتُحسب وتُعلن تلقائياً إن اختار)."""
    ref = db.collection("leaderboard").document("countdown")
    snap = ref.get()
    c = snap.to_dict() if snap.exists else None
    if not c or not c.get("start") or not c.get("end"):
        return None
    try:
        end = dt.datetime.fromisoformat(c["end"].replace("Z", "+00:00"))
    except Exception:
        return None
    if dt.datetime.now(dt.timezone.utc) < end or c.get("pushedEnd") == c["end"]:
        return None
    ref.set({"pushedEnd": c["end"]}, merge=True)
    key = "r" + end.astimezone(TZ).strftime("%Y%m%d%H%M")
    if db.collection("results").document(key).get().exists:
        return {"already": True}
    if c.get("auto"):
        return to_teachers("⏰ انتهى العداد", "حان موعد إعلان الفائزين. افتح المقرأة الآن لتُحسب النقاط ويُعلن الفائزون تلقائياً.", "round-" + key, "./#/teacher")
    return to_teachers("⏰ انتهى العداد", "نتائج الجولة جاهزة. افتح المقرأة لتراجعها وتعلنها.", "round-" + key, "./#/teacher")


AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def run_month_report(local: dt.datetime) -> dict | None:
    """أول كل شهر بعد السابعة صباحاً، مرة واحدة: تنبيه المعلم بأن تقرير الشهر الماضي جاهز."""
    if local.day != 1 or local.hour < 7 or quiet(local):
        return None
    prev = (local.replace(day=1) - dt.timedelta(days=1))
    ym = prev.strftime("%Y-%m")
    ref = db.collection("settings").document("monthReport")
    st = ref.get()
    if st.exists and (st.to_dict() or {}).get("last") == ym:
        return None
    ref.set({"last": ym})
    label = f"{AR_MONTHS[prev.month - 1]} {ar_num(prev.year)}"
    return to_teachers(f"📄 تقرير شهر {label} جاهز", "الأرقام والأوائل والنجوم الصاعدة ومن يحتاج متابعة في صفحة واحدة. احفظه PDF أو أرسله للإدارة.", "month-report-" + ym, f"./#/teacher/report/{ym}")


def run_week_usage(local: dt.datetime) -> dict | None:
    """كل سبت بعد الثامنة مساءً، مرة واحدة: ملخّص استخدام الأسبوع للمعلم."""
    if local.weekday() != 5 or local.hour < 20 or quiet(local):
        return None
    st_ref = db.collection("settings").document("usageWeek")
    st = st_ref.get()
    today = local.strftime("%Y-%m-%d")
    if st.exists and (st.to_dict() or {}).get("last") == today:
        return None
    days = {(local.date() - dt.timedelta(days=i)).isoformat() for i in range(7)}
    names = {d.id: (d.to_dict() or {}).get("name") or d.id for d in db.collection("roster").stream()}
    hours, per = [0] * 24, {}
    for u in db.collection("usage2").stream():
        x = u.to_dict() or {}
        for day, hs in (x.get("d") or {}).items():
            if day not in days:
                continue
            for h, n in (hs or {}).items():
                try:
                    hours[int(h)] += int(n)
                except Exception:
                    continue
                per[u.id] = per.get(u.id, 0) + int(n)
    total = sum(hours)
    st_ref.set({"last": today, "total": total})
    if not total:
        return {"total": 0}
    peak = max(range(24), key=lambda h: hours[h])
    top = [names.get(pn, pn) for pn, _ in sorted(per.items(), key=lambda kv: -kv[1])[:3] if pn in names]
    active = len([pn for pn in per if pn in names])
    zero = len(names) - active
    mins = f"{ar_num(total // 60)} ساعة و{ar_num(total % 60)} دقيقة" if total >= 60 else f"{ar_num(total)} دقيقة"
    body = (f"دخل {ar_num(active)} من {ar_num(len(names))} طالباً · مجموع {mins} · أكثر وقت: {hour_label(peak)}"
            + (f" · الأنشط: {'، '.join(top)}" if top else "") + (f" · لم يدخل {ar_num(zero)}" if zero else ""))
    return to_teachers("📊 ملخّص استخدام الأسبوع", body, "usage-week-" + today, "./#/teacher/watch")



# ------------------------------------------------------------ ✋ التسجيل المسبق في بطولة الأبطال
# يُغلق التسجيل في موعده ثم تُجرى القرعة بين المسجّلين (مثل firstRound في js/heroes.js) وتُرسل لكل طالب مباراته.
# يحجز الحدث بمعاملة حتى لا يجريها جهاز المعلم والخادم معاً.
import random as _rnd


def _rid() -> str:
    return "".join(_rnd.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(8)) + format(int(time.time() * 1000), "x")[-4:]


def _ayahs(s: int) -> int:
    ayah_words(1, 1)  # يحمّل الملف
    try:
        return len(_WORDS[s - 1])
    except Exception:
        return 7


def _pick_passage(t: dict, n: int) -> dict:
    pool = [int(x) for x in (t.get("pool") or []) if 1 <= int(x) <= 114]
    if not pool:
        return {"surah": 112, "from": 1, "to": 4}
    n = max(1, int(n or 1))
    s = _rnd.choice(pool)
    c = _ayahs(s)
    if c <= n:
        return {"surah": s, "from": 1, "to": c}
    a = _rnd.randint(1, c - n + 1)
    return {"surah": s, "from": a, "to": a + n - 1}


def _first_round(t: dict, studs: list[dict], now: dt.datetime) -> list[dict]:
    counts = t.get("counts") or []
    n1 = counts[0] if counts else 7
    iso = now.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    dl = (now + dt.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    out = []
    for cid in t["classIds"]:
        L = [{"pn": x["pn"], "name": x["name"], "classId": cid} for x in studs if x["classId"] == cid]
        _rnd.shuffle(L)
        if len(L) % 2:
            pick = L.pop(_rnd.randrange(len(L)))
            out.append({"id": _rid(), "round": 1, "stage": "class", "classId": cid, "slot": 999, "a": pick, "b": None, "bye": True, "done": True, "winner": pick["pn"], **_pick_passage(t, n1), "createdAt": iso})
        for i in range(0, len(L), 2):
            out.append({"id": _rid(), "round": 1, "stage": "class", "classId": cid, "slot": i // 2, "a": L[i], "b": L[i + 1], **_pick_passage(t, n1), "live": False,
                        "startAt": None, "deadline": dl, "ra": None, "rb": None, "tb": 0, "hist": [], "done": False, "createdAt": iso})
    return out


@firestore.transactional
def _claim_reg(tr, ref, now_ms: int):
    snap = ref.get(transaction=tr)
    x = snap.to_dict() if snap.exists else None
    if not x or x.get("status") != "open" or int(x.get("closeMs") or 0) > now_ms:
        return None
    tr.update(ref, {"status": "drawing", "drawAt": now_iso(), "drawBy": "server"})
    return x


def run_hero_reg() -> dict | None:
    ref = db.collection("leaderboard").document("heroReg")
    pre = ref.get()
    if not pre.exists or (pre.to_dict() or {}).get("status") != "open":
        return None
    reg = _claim_reg(db.transaction(), ref, int(time.time() * 1000))
    if not reg:
        return None
    created = None
    try:
        R = db.collection("leaderboard").document("heroRegs").get().to_dict() or {}
        draft, cls = reg.get("draft") or {}, set((reg.get("draft") or {}).get("classIds") or [])
        seen, studs = set(), []
        for k, v in R.items():
            if k == "_id" or R.get("_id") != reg.get("id") or not isinstance(v, dict) or not v.get("pn") or v["pn"] in seen:
                continue
            ro = db.collection("roster").document(str(v["pn"])).get()
            if not ro.exists:
                continue
            r = ro.to_dict() or {}
            if r.get("classId") not in cls:
                continue
            seen.add(v["pn"])
            studs.append({"pn": v["pn"], "name": r.get("name") or v.get("name") or "", "classId": r.get("classId")})
        name = reg.get("name") or draft.get("name") or "الأبطال"
        if len(studs) < 2:
            ref.update({"status": "done", "fail": True, "n": len(studs), "doneAt": now_iso()})
            for x in studs:
                _student_notif(x["pn"], _rid(), {"type": "hero", "title": f"{name}: لم يكتمل العدد", "body": "لم يسجّل عدد كافٍ للقرعة، فأُجّلت البطولة. شكراً لحماسك!", "link": "./#/student", "tag": "hero-reg-" + reg["id"]})
            return {"fail": True, "n": len(studs)}
        now = dt.datetime.now(dt.timezone.utc)
        used = {x["classId"] for x in studs}
        t = {**draft, "name": name, "status": "running", "stage": "class", "classIds": [c for c in (draft.get("classIds") or []) if c in used],
             "classChamps": {}, "reg": reg["id"], "createdAt": now_iso()}
        t.pop("id", None)
        # بطولة هذا التسجيل موجودة مسبقاً: لا نكررها
        prev = list(where(db.collection("tourneys"), "reg", "==", reg["id"]).limit(1).stream())
        if prev:
            ref.update({"status": "done", "tid": prev[0].id, "doneAt": now_iso()})
            return {"tid": prev[0].id, "dup": True}
        tref = db.collection("tourneys").document()
        tref.set(t)
        created = tref.id
        ms = _first_round(t, studs, now)
        b = db.batch()
        for m in ms:
            mid = m.pop("id")
            m["id"] = mid
            b.set(tref.collection("matches").document(mid), {k: v for k, v in m.items() if k != "id"})
        b.commit()
        hours = 24  # مهلة كل مباراة قبل النصف النهائي، بلا تمديد (MATCH_H في js/heroes.js)
        # أُنشئت البطولة ومبارياتها: نغلق التسجيل الآن، فلا يعيد خطأ في الإشعارات القرعة من جديد
        ref.update({"status": "done", "tid": tref.id, "n": len(studs), "doneAt": now_iso()})
        for m in ms:
            if m.get("bye"):
                _student_notif(m["a"]["pn"], _rid(), {"type": "hero", "title": f"🍀 {name}: تأهلت بالقرعة", "body": "عدد المتسابقين في صفك فردي، فتأهلت مباشرة إلى الدور ٢. استعد!".translate(AR_DIGITS), "link": "./#/student", "tag": "hero-" + tref.id})
                continue
            for me, op in ((m["a"], m["b"]), (m["b"], m["a"])):
                _student_notif(me["pn"], _rid(), {"type": "hero", "title": f"⚔️ {name}: الدور ١", "body": f"مباراتك ضد {op['name']}. ادخل لترى مقطعك وسلّم تلاوتك خلال {str(hours).translate(AR_DIGITS)} ساعة.", "link": f"./#/student/hero/{m['id']}", "tag": "hero-" + m["id"]})
        n = {"type": "hero", "title": f"🏆 انطلقت بطولة {name}!", "body": f"جرت القرعة بين {str(len(studs)).translate(AR_DIGITS)} متسابقاً. ادخل تبويب «الأبطال» لترى خصمك في الدور الأول.", "link": "./#/student", "tag": "hero-" + tref.id, "classId": "all", "createdAt": now_iso()}
        db.collection("notifs").document(_rid()).set(n)
        ref.update({"status": "done", "tid": tref.id, "n": len(studs), "doneAt": now_iso()})
        return {"tid": tref.id, "n": len(studs), "matches": len([m for m in ms if not m.get("bye")])}
    except Exception:
        # لا يُعاد فتح التسجيل إن أُنشئت البطولة (كان ذلك يكرر القرعة كل دورة)
        ref.update({"status": "done", "tid": created, "doneAt": now_iso()} if created else {"status": "open"})
        raise


@app.post("/cron")
def cron(x_cron_secret: str | None = Header(None)):
    if not CRON_SECRET or not x_cron_secret or not hmac.compare_digest(x_cron_secret, CRON_SECRET):
        raise HTTPException(403, "غير مسموح.")
    now = now_iso()
    anns = []
    for d in where(db.collection("announcements"), "status", "==", "scheduled").stream():
        if (d.to_dict().get("sendAt") or "9999") <= now:
            try:
                anns.append({"ann": d.id, **publish_announcement(d.id)})
            except Exception as e:  # إعلان واحد معطوب لا يوقف الباقي
                anns.append({"ann": d.id, "error": str(e)[:200]})
    local, cfg = dt.datetime.now(TZ), notify_cfg()
    flushed = 0
    if not quiet(local):
        try:
            flushed = flush_deferred()
        except Exception as e:
            print("flush error", e, flush=True)
    try:
        starts = run_task_starts()
    except Exception as e:
        starts = [{"error": str(e)[:200]}]
    reminders = run_reminders(local, cfg)
    try:
        streaks = run_streaks(local, cfg)
    except Exception as e:
        streaks = {"error": str(e)[:200]}
    try:
        board = run_board(local, cfg)
    except Exception as e:
        board = {"error": str(e)[:200]}
    try:
        teacher = run_teacher(local)
    except Exception as e:
        teacher = {"error": str(e)[:200]}
    try:
        rnd = run_round_end(local)
    except Exception as e:
        rnd = {"error": str(e)[:200]}
    try:
        week = run_week_usage(local)
    except Exception as e:
        week = {"error": str(e)[:200]}
    try:
        mrep = run_month_report(local)
    except Exception as e:
        mrep = {"error": str(e)[:200]}
    try:
        hreg = run_hero_reg()
    except Exception as e:
        hreg = {"error": str(e)[:200]}
    try:
        aiq = run_ai_queue()
    except Exception as e:
        aiq = [{"error": str(e)[:200]}]
    db.collection("settings").document("cron").set({"lastRun": now, "announcements": len(anns), "reminders": len(reminders), "aiQueue": len(aiq)})
    return {"ai": aiq, "announcements": anns, "starts": starts, "reminders": reminders, "streaks": streaks, "board": board, "teacher": teacher, "week": week, "round": rnd, "monthReport": mrep, "heroReg": hreg, "deferredSent": flushed}
