"""Spike S5: lightweight CPU System 1 stack for Wrapped 2026.

Models (self-hosted with SHA-256 verification via download_system1.py):
- Zeolit/lettuce-thymos-26m-v1 (28 emotions, multi-label, 28 MB int8 ONNX, Apache-2.0)
- sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 (384-d embeddings, 113 MB int8 ONNX, Apache-2.0)

Run (tokenizers pinned exact; ephemeral overlay, does not modify pyproject/uv.lock):
    cd server
    python scripts/download_system1.py
    uv run --with tokenizers==1.0.0 python scripts/spike_s5_system1.py

Note: tokenizers==1.0.0 uses the compiled tokenizer API (`compile()`, `compiled.token_to_id`).
"""

from __future__ import annotations

import hashlib
import json
import statistics
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Padding, Tokenizer, Truncation

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "models"
MAX_LEN = 96
THREADS = 2


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_manifest(manifest_name: str, folder: str) -> Path:
    manifest = json.loads((ROOT / "server" / manifest_name).read_text(encoding="utf-8"))
    target_dir = MODELS / folder
    for remote, meta in manifest["files"].items():
        p = target_dir / meta["target"]
        if not p.exists() or sha256(p) != meta["sha256"]:
            raise SystemExit(
                f"Missing or unverified {p}. Run: python server/scripts/download_system1.py"
            )
    return target_dir


def softmax(z: np.ndarray) -> np.ndarray:
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)


def train_linear_head(X: np.ndarray, y: list[int], classes: int) -> tuple[np.ndarray, np.ndarray]:
    """Multinomial logistic regression on frozen embeddings, pure numpy."""
    n, d = X.shape
    Y = np.eye(classes, dtype=np.float32)[np.array(y)]
    W = np.zeros((d, classes), dtype=np.float32)
    b = np.zeros(classes, dtype=np.float32)
    lr, l2 = 0.8, 0.01
    for _ in range(600):
        p = softmax(X @ W + b)
        grad = (p - Y) / n
        W -= lr * (X.T @ grad + l2 * W)
        b -= lr * grad.sum(axis=0)
    return W, b


def make_session(path: Path) -> ort.InferenceSession:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = THREADS
    opts.inter_op_num_threads = 1
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def make_compiled_tokenizer(path: Path, pad_id: int, pad_token: str, max_len: int):
    tok = Tokenizer.from_file(str(path))
    tok.truncation = Truncation(max_length=max_len)
    tok.padding = Padding(pad_id=pad_id, pad_token=pad_token)
    return tok.compile()


ARCH_BANK = {
    "warm_supporter": [
        "ты всё сделаешь хорошо, я верю в тебя", "не грусти, я тебя обнимаю и поддерживаю",
        "ты молодец, так стараешься, горжусь тобой", "согрейся хорошо, береги себя пожалуйста",
        "спасибо что ты есть у меня, очень ценю тебя",
    ],
    "witty_joker": [
        "я встал с кровати — подъём моего уровня жизни", "моя кошка умнее меня, она уже спит а я пишу сюда",
        "сходил в спортзал, заплатил деньги за самую дорогую прогулку до холодильника",
        "кто рано встаёт, тому бог подаёт кофе а потом работа", "плачу налоги чтобы комары жили лучше",
    ],
    "dry_planner": [
        "план на неделю расписан по дням в таблице", "собираемся в девять утра, не опаздываем",
        "посчитал расходы: билеты, отель и еда входят в смету", "список покупок готов, все пункты закрыты",
        "напоминаю про встречу завтра в четырнадцать ноль ноль",
    ],
    "deep_philosopher": [
        "что если время — это просто наше ощущение движения", "почему человек ищет смысл там где его нет",
        "мы меняемся каждый год и всё равно остаёмся собой", "ночью мысли о бесконечности космоса успокаивают",
        "кажется что судьба — это цепочка случайных решений",
    ],
    "anxious_venter": [
        "всё плохо, опять ничего не успеваю и надежд нет", "переживаю до жути, не могу успокоиться уже час",
        "устал от всего этого кошмара, хочется кричать", "боюсь завтрашнего дня, думаю что всё провалю",
        "сил больше нет, выгорел окончательно на работе",
    ],
}

ARCH_HELDOUT = [
    ("у тебя всё получится, я всегда рядом и поддержу любой твой выбор", "warm_supporter"),
    ("хватит себя винить, ты большой молодец и заслуживаешь отдыха", "warm_supporter"),
    ("пусть у тебя сегодня будет лёгкий день, береги себя мой хороший", "warm_supporter"),
    ("мой будильник звенит так, будто подает в суд на мое право спать", "witty_joker"),
    ("сделал себе кофе, он горячий как мои планы на эту неделю — сгорели", "witty_joker"),
    ("диплом нужен чтобы с ним можно было строить дом, а я строю из него бумажный кораблик", "witty_joker"),
    ("маршрут по городу построил в гугл-картах, закладки сохранены, тайминги проверены", "dry_planner"),
    ("чек-лист документов готов, в сумке лежат по порядку с первого до пятого", "dry_planner"),
    ("звонок в 11, перерыв в 12, вторая встреча в 13:30 — всё в календаре", "dry_planner"),
    ("мне кажется, каждый разговор — это два мира, которые на минуту соприкасаются", "deep_philosopher"),
    ("зачем люди строят планы на десять лет, если не знают себя сейчас", "deep_philosopher"),
    ("память о старом городе сильнее самого города, ведь строения меняются а чувства нет", "deep_philosopher"),
    ("снова паника накатывает, кажется что я всё порчу во всём", "anxious_venter"),
    ("не сплю до утра, в голове страшные мысли что меня все бросят", "anxious_venter"),
    ("нервы на пределе, не выдерживаю больше этих проблем и неразберихи", "anxious_venter"),
]

# Training bank for the tiny tilt head (strictly disjoint from HELDOUT_TILT).
TRAIN_TILT = {
    "work": [
        "отправь презентацию клиенту до обеда", "сегодня вечером созвон с руководителем по результатам квартала",
        "отчёт по выручке готов, скинул в общую папку на сервере", "задача по багу в интерфейсе назначена на меня в джире",
        "перенесём дедлайн сдачи макетов на понедельник после обеда", "коллега из отдела кадров прислала справку на работу",
        "начальник просит подписать акт выполненных работ сегодня", "созвон по плану разработки длился два часа без перерыва",
        "нужно срочно сдать бухгалтерский отчёт и закрывающие документы", "какой приоритет у этой задачи, к демо успеем доделать фичу",
        "письмо на почту рабочую отправил, проверь в папке входящие", "совещание с инвесторами перенесли на завтра в десять утра",
        "договор подряда надо отдать на проверку юристам компании", "зарплата пришла вовремя, премию за проект обещали в пятницу",
        "рабочий график на новогодние праздники вывесили на доске", "проект тормозит из-за согласования сметы с руководством",
        "подготовь таблицу KPI для пятничного отчёта директору", "сервер лег после обновления, админы чинят доступ для офиса",
        "напиши код ревью для ветки релиза до конца рабочего дня", "завтра последний день перед отпуском, передам дела заместителю",
    ],
    "study": [
        "завтра сдавать контрольную по алгебре в девятом классе", "преподаватель задал реферат на пятнадцать страниц к сессии",
        "кто был на утренней лекции по философии, дайте тетрадь списать", "лабораторный практикум в институте перенесли в другую аудиторию",
        "экзамен по английскому сдал на четверку, радости полные штаны", "готовимся к коллоквиуму вместе в библиотеке университета",
        "зачёт по физре получен автоматом, сдача норматива принята", "домашнее задание по геометрии в девятом номере не решается",
        "студенческий билет потерял в деканате, надо восстанавливать", "курсовая работа по экономике проверяется на антиплагиат",
        "учебный год начинается первого сентября с линейки и звонка", "семинар по психологии был интересный, обсуждали теории",
        "расписание пар на втором курсе изменили, в среду теперь информатика", "дипломную работу сдала научному руководителю на проверку",
        "учитель математики проверяет таблицу умножения у доски", "стипендию начислили только тем кто закрыл все зачёты без долгов",
        "репетитор по химии помогает решать задачи для подготовки к егэ", "в субботу экзамен на права, волнуюсь за вождение",
        "бакалавриат окончил с красным дипломом в прошлом июне", "пропустил три пары подряд из-за болезни, нужно отработать",
    ],
    "friendly": [
        "пойдем гулять вечером в парк, пообщаемся по душам", "вчера так угорали над видео, хорошо посидели с друзьями",
        "люблю тебя мой лучший друг, всегда выручаешь в трудную минуту", "заходи в гости на чай, я испекла вкусный яблочный пирог",
        "как же я рад тебя видеть, давно не встречались вживую", "приглашаю тебя на мой день рождения в ресторан в пятницу",
        "поржали с шутки до слёз, ты просто юморист от бога", "хочу тебя обнять крепко, настроение от нашего разговора поднялось",
        "посидим с ребятами в кафе, поболтаем ни о чём серьёзном", "отправил тебе смешную гифку, посмотри какой кот танцует",
        "отлично отдохнули вместе на шашлыках в субботу у костра", "скучаю без нашей компании, давайте собираться чаще",
        "рассказал другу смешной случай из детства про наше лето на даче", "подруги пришли в кино на новую комедию, ухохотались",
        "дружеская шутка про понедельник, от которой все улыбнулись", "пошли на концерт любимой группы вместе, билеты взял",
        "напиши как будешь свободен, погуляем и поболтаем по душам", "обожаю нашу беседу, с тобой всегда весело и легко",
        "приятно общаться с таким добрым и отзывчивым человеком как ты", "завтра у меня хорошая новость, расскажу тебе за кружкой чая",
    ],
    "gaming": [
        "пойдем пятером в рейтинговый матч, надо поднять ммр в лоле", "на стриме смотрел турнир по кс, финал был мощный",
        "прокачал персонажа до восьмидесятого уровня за ночь в мморпг", "го в батлу на острове, садись к пулемету в джипе",
        "новый скин выпал из кейса в кс за триста рублей", "танк не тянет агро на боссе, хилер не успевает лечить рейд",
        "нашел редкий меч в данжоне, потратил кучу времени", "мидер слил лайн на первой минуте, саппорт ушел в лес",
        "установил мод на графику, фпс упал до тридцати", "прошли полностью сюжетку за сорок часов геймплея",
        "кто играет в шахматы онлайн в быстрые партии на блиц", "зарядил ульту и зашел в спину врагам на точке б",
        "сервер майнкрафта свой поднял, построили огромный замок", "новый патч в игре поменял баланс персонажей",
        "упал с крыши в пубге, рандомный тиммейт не поднял", "рейд на дракона провели идеально, взяли ачивку без смертей",
        "катка была эпичная, взял трипл кил на центральной линии", "го катки на выходных, отыграем прошлые поражения",
    ],
    "smalltalk": [
        "на улице снегопад и минус десять, одевай теплую шапку", "приготовила сегодня на обед супчик и салат из свежих овощей",
        "пошел спать пораньше, завтра ранний подъем в шесть утра", "сходил постирать вещи в машинке, сушу белье на балконе",
        "посмотрел серию сериала перед сном с чашкой теплого какао", "сегодня просто отдыхаю дома под пледом ничего не делаю",
        "купил в супермаркете продукты на неделю, сумки тяжелые", "прогулялся с собакой во дворе сорок минут вечером",
        "поменял постельное белье и помыл полы в квартире", "выпил два стакана воды, утром голова чуть тяжелая",
        "заварил чай с мятой, сижу у окна смотрю на дождь", "почистил зубы и лег отдыхать, день был обычный",
        "в холодильнике пусто, закажу доставку пиццы домой", "температура за окном плюс пятнадцать, весна наступает",
        "проснулся в восемь утра, позавтракал овсянкой с бананом", "купил новые тапочки домашние мягкие очень удобные",
        "поливал цветы на подоконнике, фикус вырос огромный", "встретил соседа на лестничной клетке, поздоровались",
        "лежу на кровати листаю ленту в телефоне перед сном", "вышел выбросить мусор во двор, вернулся за пять минут",
    ],
}

HELDOUT_TILT = [
    ("по созвону с руководителем решили переносить демо на следующую среду", "work"),
    ("клиент прислал правки по договору, надо сегодня отправить исправленную версию", "work"),
    ("кто ставил деплой на продакшен? у нас сейчас баг на лендинге", "work"),
    ("завтра коллоквиум по теории вероятностей, кто готов отвечать билет семь", "study"),
    ("домашка по линейке вообще не сходится, сколько получилось в номере пять", "study"),
    ("препод сказал принести отчёт по практике в печатном виде в четверг", "study"),
    ("сходим в пятницу в новый бургерный в центре? давай соберём пацанов", "friendly"),
    ("ты че такой смешной сегодня, реально не могу перестать смеяться с этого голосового", "friendly"),
    ("давай в выходные у меня дома посидим, я закажу еду, посмотрим хорошее кино", "friendly"),
    ("пятером катали в лол до трех ночи, на пятой карте нас в лейте разнесли", "gaming"),
    ("мне скин за пять кусков выпал в кс, сегодня мой день", "gaming"),
    ("кто в пати на рейд по четвергам? танк опять не зашёл в дискорд", "gaming"),
    ("утро доброе, вставал сегодня через силу, мечтаю о выходных", "smalltalk"),
    ("сварил гречку с сосисками, оказалось вкусно, рекомендую", "smalltalk"),
    ("погода сегодня плюс пять и мокро, зонт бери если выйдешь", "smalltalk"),
]

C7_TRAPS = [
    ("ахахах представляешь работа заебала так что я вместо отпуска в танки играть пойду, ну ты понял лол", "friendly"),
    ("друзья приходите в субботу на дачу, работы там много но отдыхать тоже будем весело, шашлык и костер", "friendly"),
    ("коллеги, смету подписали, давайте к шести закроем все задачи чтобы отчёт успеть к пятнице", "work"),
    ("катка была эпичная, я на миде сделал трипл кил и мы выиграли рейтинг", "gaming"),
    ("экзамен по матану завтра в восемь утра, боюсь не сдать и пойти на пересдачу", "study"),
    ("ладно хватит шутить про мой начальник, давай лучше поговорим где ты был вчера вечером и с кем гулял? вчера отлично посидели в баре с ребятами, потом еще в клуб пошли и до трех танцевали. Да блин вчера реально весело было, несмотря на то что утром на работу вставать. Не важно, выходные скоро, пойдем еще раз", "friendly"),
]


def main() -> None:
    thymos_dir = verify_manifest("model_manifest.json", "thymos")
    emb_dir = verify_manifest("model_manifest_system1.json", "system1")
    print(f"Models verified by SHA-256. onnxruntime={ort.__version__}")

    # Thymos
    lm = json.loads((thymos_dir / "labels.json").read_text(encoding="utf-8"))
    labels = lm["labels"]
    thrs = np.array(lm["thresholds"], dtype=np.float32)
    ct = make_compiled_tokenizer(thymos_dir / "tokenizer.json", 1, "<pad>", int(lm["max_length"]))
    t0 = time.perf_counter()
    s_em = make_session(thymos_dir / "model_quantized.onnx")
    load_t = (time.perf_counter() - t0) * 1000

    def emo_predict(texts: list[str], batch: int = 8) -> np.ndarray:
        out = []
        for s in range(0, len(texts), batch):
            e = ct.encode_batch(texts[s : s + batch])
            ids = np.array([x.ids for x in e], dtype=np.int64)
            m = np.array([x.attention_mask for x in e], dtype=np.int64)
            out.append(s_em.run(None, {"input_ids": ids, "attention_mask": m})[0])
        return np.vstack(out).astype(np.float32)

    warm = ["привет как дела сегодня"] * 16
    emo_predict(warm)
    t0 = time.perf_counter()
    p100 = emo_predict(warm * 6 + warm[:4], batch=8)[:100]
    emo_100_ms = (time.perf_counter() - t0) * 1000
    print(f"\nThymos load={load_t:.0f} ms; 100 texts (batch 8, {THREADS} threads): {emo_100_ms:.0f} ms ({emo_100_ms/100:.2f} ms/item)")
    samples = [
        "ахахаха ну это гениально, ржу до слёз",
        "мне очень грустно сегодня",
        "боюсь что завтра провалю экзамен",
        "спасибо тебе огромное за помощь",
    ]
    for text, row in zip(samples, emo_predict(samples)):
        top = np.argsort(-row)[:2]
        above = [labels[i] for i in range(len(labels)) if row[i] >= thrs[i]]
        print(f"  {text:40s} -> top={labels[top[0]]}({row[top[0]]:.2f}),{labels[top[1]]}({row[top[1]]:.2f}) thresholds_pass={above}")

    # MiniLM embeddings
    ce = make_compiled_tokenizer(emb_dir / "tokenizer.json", 0, "<pad>", MAX_LEN)
    t0 = time.perf_counter()
    s_emb = make_session(emb_dir / "model_quint8_avx2.onnx")
    load_e = (time.perf_counter() - t0) * 1000

    def encode(texts: list[str], batch: int = 32) -> np.ndarray:
        out = []
        for s in range(0, len(texts), batch):
            e = ce.encode_batch(texts[s : s + batch])
            ids = np.array([x.ids for x in e], dtype=np.int64)
            m = np.array([x.attention_mask for x in e], dtype=np.int64)
            tt = np.array([x.type_ids for x in e], dtype=np.int64)
            arr = np.asarray(s_emb.run(None, {"input_ids": ids, "attention_mask": m, "token_type_ids": tt})[0], dtype=np.float32)
            fm = m[:, :, None].astype(np.float32)
            v = (arr * fm).sum(axis=1) / np.clip(fm.sum(axis=1), 1e-9, None)
            v = v / np.linalg.norm(v, axis=1, keepdims=True)
            out.append(v)
        return np.vstack(out)

    encode(warm[:8])
    print(f"\nMiniLM session load={load_e:.0f} ms, max_len={MAX_LEN}, mean pooling")

    # Style archetypes with example bank
    akeys = list(ARCH_BANK.keys())
    abank = {k: encode(ARCH_BANK[k]) for k in akeys}
    q = encode([t for t, _ in ARCH_HELDOUT])
    s = np.stack([np.sort(q @ abank[k].T, axis=1)[:, -2:].mean(axis=1) for k in akeys], axis=1)
    w_corr = sum(1 for i, (_, g) in enumerate(ARCH_HELDOUT) if akeys[s[i].argmax()] == g)
    p_corr = sum(
        1
        for p in range(5)
        if akeys[s[p * 3 : (p + 1) * 3].mean(axis=0).argmax()] == ARCH_HELDOUT[p * 3][1]
    )
    print(f"Mirror style via example bank (kNN k=2): held-out windows {w_corr}/15, person-level (3 windows avg) {p_corr}/5")

    # Tiny tilt head
    tkeys = list(TRAIN_TILT.keys())
    tr_texts, tr_y = [], []
    for i, k in enumerate(tkeys):
        for text in TRAIN_TILT[k]:
            tr_texts.append(text)
            tr_y.append(i)
    X = encode(tr_texts)
    t0 = time.perf_counter()
    W, b = train_linear_head(X, tr_y, len(tkeys))
    tr_ms = (time.perf_counter() - t0) * 1000
    print(f"Tilt linear head trained on {len(tr_texts)} phrases in {tr_ms:.1f} ms (weights {W.nbytes} bytes)")

    for name, dataset in (("Held-out single messages", HELDOUT_TILT), ("C7 traps & mixed", C7_TRAPS)):
        probs = softmax(encode([t for t, _ in dataset]) @ W + b)
        corr = sum(1 for i, (_, g) in enumerate(dataset) if tkeys[probs[i].argmax()] == g)
        print(f"  {name}: {corr}/{len(dataset)} ({corr/len(dataset):.0%})")
        for i, (text, g) in enumerate(dataset):
            pred = tkeys[probs[i].argmax()]
            if pred != g:
                print(f"    MISS gold={g} pred={pred} (p={probs[i].max():.2f}) | {text[:60]}")

    # Combined 1000-text end-to-end latency
    base = [t for t, _ in HELDOUT_TILT]
    texts_1000 = [base[i % len(base)] for i in range(1000)]
    t0 = time.perf_counter()
    for s0 in range(0, 1000, 32):
        encode(texts_1000[s0 : s0 + 32])
    emb_ms = (time.perf_counter() - t0) * 1000
    t0 = time.perf_counter()
    emo_predict(texts_1000, batch=32)
    em_ms = (time.perf_counter() - t0) * 1000
    print(f"\n1000 texts ({THREADS} threads): embeddings={emb_ms:.0f} ms, emotions={em_ms:.0f} ms, combined={(emb_ms+em_ms)/1000:.2f} s")
    print("Synthetic phrases only: not measured on real chat exports, labeled slang set, or target VPS CPU.")


if __name__ == "__main__":
    main()
