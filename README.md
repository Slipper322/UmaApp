# Uma Analytics

Веб-приложение для трекинга и углубленной статистической аналитики результатов **Team Race** в *Umamusume: Pretty Derby*. Позволяет управлять составом ростера 5×3, распознавать очки со скриншотов через EasyOCR и оценивать стабильность, форму и реальный вклад каждого персонажа в команду.

<p align="center">
  <img src="docs/screenshots/stats.png" alt="Аналитика и метрики Uma Analytics" width="900">
</p>

---

## Основные возможности

- **Тактический ростер 5×3**: управление слотами по дистанциям (`Sprint`, `Mile`, `Medium`, `Long`, `Dirt`), защита от дублирования персонажа в активной команде, автоматическое определение **MVP** и **LVP** (как по группе, так и по всему составу).
- **Умный ввод данных и OCR**:
  - Автоматическое распознавание скриншотов результатов (`EasyOCR` + `OpenCV`) с привязкой к профилям активного ростера и защитой от дубликатов.
  - Быстрая вставка скриншотов или списков очков через `Ctrl + V`.
  - Серийный табличный ввод с клавиатурной навигацией.
- **UmaDump** — синхронизация воспитанных ум и реальных результатов Team Trials из локальной папки экспорта. Ручная загрузка JSON доступна в браузере.
- **Симуляция Team Trials** — прогоны всех импортированных билдов, сравнение с активным ростером и подбор состава 5×3 в WebAssembly.
- **Статистический хаб (30+ метрик)**: `Smart MVP Points`, `CPI`, `Z-Score`, `Peak Potential (Top 20%)`, `Floor Risk (Bot 20%)`, коэффициент вариации (`CV %`), `Stability`, линейный тренд (`Slope`), индекс усталости (`Fatigue`), `Momentum`, аномалии (`IQR`), графики истории и разброса (`Chart.js`).
- **Сравнение профилей**: 3 режима (ручной выбор до 15 профилей, весь активный ростер, дуэль билдов одной Умы), Head-to-Head Diff таблица и мульти-радар.
- **Глобальные топ-листы**: 12 рейтингов по боевой мощи, надежности и зоне риска.
- **Управление базой и кастомизация**: 3-колоночный редактор БД (`Персонажи → Профили → Забеги`), синхронизация справочника с Gametora или оффлайн-импорт из `data/650.json`, 3 базовые темы и 5 цветовых акцентов.

<details>
<summary>Скриншоты интерфейса (Ростер 5×3, OCR, Сравнение)</summary>

| Ростер 5×3 | Проверка OCR |
| :---: | :---: |
| ![Ростер 5x3](docs/screenshots/roster.png) | ![Проверка OCR](docs/screenshots/ocr-review.png) |

![Сравнение профилей](docs/screenshots/compare.png)

</details>

---

## Технологический стек

- **Backend**: Python 3.10+, FastAPI, SQLAlchemy, Pydantic, SQLite
- **OCR / CV**: EasyOCR, OpenCV (`opencv-python-headless`), NumPy
- **Парсинг справочника**: `httpx`, `BeautifulSoup4`
- **Frontend**: Vanilla ES Modules, CSS Design Tokens, Chart.js (CDN)
- **Тестирование**: `pytest`

---

## Docker Compose с UmaDump

UmaDump работает на Windows рядом с игрой, а контейнер UmaApp читает папку экспорта. SQLite и веса EasyOCR сохраняются в томе `uma-data`.

1. Создайте папку экспорта и настройки Compose из корня проекта.

   ```powershell
   New-Item -ItemType Directory -Force .\umadump-exports
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Укажите эту папку в поле **Output folder** в UmaDump. Включите экспорт воспитанных ум и реплеев Team Stadium, запустите UmaDump и откройте в игре список воспитанных ум. Для уже настроенной папки задайте `UMADUMP_OUTPUT_DIR` в `.env`, например `D:/UmaDump/exports`. [Руководство UmaDump](https://werseter.github.io/umadump/)
3. Запустите Docker Desktop, затем выполните команду.

   ```powershell
   docker compose up --build -d
   ```

4. Откройте `http://127.0.0.1:8000` → **Мои умы**. UmaApp проверяет экспорт каждые 10 секунд. Часовой пояс дат реплеев задаёт `UMAAPP_TZ`, а интервал проверки — `UMADUMP_POLL_SECONDS` в `.env`.

Для просмотра журнала синхронизации используйте `docker compose logs -f umaapp`. Чтобы подключить UmaDump без Docker, задайте `UMADUMP_DIR` абсолютным путём к папке экспорта перед запуском UmaApp.

## Быстрый старт без Docker

### 1. Клонирование и виртуальное окружение

```bash
git clone https://github.com/Slipper322/UmaApp.git
cd UmaApp2.0

python -m venv .venv
# Windows:
.venv\Scripts\activate
# Linux / macOS:
source .venv/bin/activate
```

### 2. Установка зависимостей

```bash
pip install -r requirements.txt
```

> **Примечание**: при первом использовании OCR-парсера `EasyOCR` автоматически скачает веса английской языковой модели (для этого при первом распознавании потребуется доступ в интернет).

### 3. Запуск приложения

```bash
# Режим разработки (auto-reload, база uma_dev.db)
python run.py --env dev

# Боевой режим (база uma_prod.db)
python run.py --env prod --host 127.0.0.1 --port 8000
```

После запуска интерфейс будет доступен по адресу: `http://127.0.0.1:8000/`

### 4. Первичное наполнение базы персонажей

Откройте вкладку **База & Настройки → Актуализация базы (Gametora / JSON)** и выберите один из способов:
1. Нажмите **Запустить актуализацию** (онлайн-парсинг Gametora).
2. Либо загрузите готовый файл `data/650.json` через форму ручной загрузки JSON.

Подробная инструкция по работе со всеми разделами находится в **[USER_GUIDE.md](USER_GUIDE.md)**.

---

## Тестирование

```bash
python run_tests.py
node --test tests/test_simulation.mjs
```

Для тестов API используйте `DATABASE_URL=sqlite:///:memory:`, чтобы приложение при запуске открыло тестовую БД. Проверка симулятора требует Node.js 22+ и запускает поставляемый WASM.

## Источники данных симулятора

В `frontend/vendor/uma-tt` включены WASM, данные и лицензии [Uma Legacy, ревизия 4dde3d4](https://github.com/pant4321/uma-legacy/tree/4dde3d4c56966a29017a39ad88b0b6638d0a1c25), использующей [Uma Race Simulator](https://github.com/kachi-dev/uma-race-simulator). Имена персонажей и навыков взяты из [Tachyon](https://github.com/sharonwoo/tachyon/tree/main/public/data).

---

## Структура проекта

```text
UmaApp2.0/
├── backend/
│   ├── api/routes/      # REST API (admin, parse, profiles, runs, settings, stats, uma)
│   ├── core/            # Конфигурация и логирование
│   ├── database/        # SQLAlchemy модели, подключение и CRUD
│   ├── schemas/         # Pydantic-схемы запросов и ответов
│   ├── services/        # OCR-парсер и движок статистических расчетов
│   ├── utils/           # Загрузчик справочника персонажей (Gametora / Game8 JSON)
│   └── main.py          # Точка входа FastAPI и раздача SPA
├── frontend/
│   ├── css/             # Токены тем, layout и компоненты UI
│   ├── js/              # Модульный фронтенд (API, аналитика, страницы)
│   └── index.html       # Единая SPA-страница
├── data/
│   └── 650.json         # Резервный справочник персонажей (формат Game8)
├── docs/
│   └── screenshots/     # Скриншоты для README и руководства пользователя
├── tests/
│   └── test_backend.py  # Модульные и интеграционные тесты
├── run.py               # CLI-запуск сервера
└── run_tests.py         # Запуск тестового набора
```

