# Локальный запуск SmartHealth Bracelet

## Backend и PostgreSQL

Открой корень проекта в PyCharm и используй существующий Python 3.11.9 из .venv. Если Python из Microsoft Store не запускается в песочнице Codex, проверяй запуск из обычного терминала PyCharm или разреши локальную проверку вне песочницы.

В корневом .env задай DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, JWT_SECRET, PASSWORD_RESET_SECRET и RATE_LIMIT_SECRET. Для Brevo укажи BREVO_API_KEY, BREVO_SENDER_EMAIL и BREVO_SENDER_NAME. Используй отдельную локальную БД для разработки и отдельные секреты для каждого назначения. JWT_SECRET должен содержать не менее 32 символов.

Команды из корня проекта:

```bash
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8085 --reload
```

Swagger доступен по адресу http://127.0.0.1:8085/docs. Для физического телефона настрой адрес компьютера в локальной сети и доступ только из доверенной сети. В production оставь тестовые маршруты выключенными.

Новая регистрация с паролем состоит из отправки запроса и подтверждения шестизначным кодом из Brevo. Существующие аккаунты продолжают входить с текущими паролями.

## Web и Expo

В frontend/ выполни npm ci, затем npm run dev. Для Expo выполни npm ci и npx expo start --web в mobile/. По умолчанию Vite использует API на 127.0.0.1:8085. Для Expo Web задай EXPO_PUBLIC_API_URL с адресом этого же локального backend. Если клиент запускается на другом origin, перечисли точные адреса через запятую в EXTRA_WEB_ORIGINS на backend.

Для нативной сборки задай SMARTHEALTH_ANDROID_PACKAGE и SMARTHEALTH_IOS_BUNDLE_ID в окружении сборки. Для BLE, нативного Google Sign-In, push и Face ID используй development build. Expo Go не содержит эти модули. Android можно собрать на Windows с Android SDK, iOS локально — на Mac с Xcode. Примеры команд для соответствующей платформы:

```bash
npx expo run:android
npx expo run:ios
```

## Google и Apple

1. В Google Cloud Console открой Google Auth Platform. Настрой Branding, Audience External / Testing и базовые scopes openid, email, profile. Дополнительные Google API для входа не нужны.
2. Создай Web OAuth Client. Добавь разрешённые JavaScript origins для своих браузерных клиентов, например http://localhost:5173 и http://localhost:8081. Для popup с callback указывать redirect URI не требуется.
3. Один Web Client ID укажи как GOOGLE_WEB_CLIENT_ID для backend, VITE_GOOGLE_WEB_CLIENT_ID для Vite и EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID для Expo. Для Vite это переменная этапа сборки. Для Expo это публичная переменная, доступная на клиенте.
4. Для Android создай отдельный клиент с package ID и SHA-1 сертификата тестовой сборки. Для iOS создай клиент с тем bundle ID, который используется в сборке. Задай GOOGLE_ANDROID_CLIENT_ID и GOOGLE_IOS_CLIENT_ID на backend, а EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID — в Expo для iOS. Для выпуска через Google Play позже проверь SHA-1 сертификата Play App Signing. Пропиши подтверждённые значения до нативной сборки.
5. Проверь новый и повторный вход, отмену окна, просроченный запрос и привязку к существующему аккаунту с его паролем. Используй тестовый аккаунт и локальную БД. OAuth Client Secret для проверки ID Token в этой реализации не используется.

Apple Sign-In пока отложен. Для подготовки App Store нужно проверить требования пункта 4.8 и условия Apple Developer Program. В нативном iOS dev build можно проверить Google отдельно от публикации.

[Настройка Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Настройка OAuth-клиентов](https://developers.google.com/workspace/guides/create-credentials) · [Руководство Expo](https://docs.expo.dev/guides/google-authentication/) · [Правила App Store](https://developer.apple.com/app-store/review/guidelines/#login-services)

## Качество воздуха, AI, push и SOS

- Запроси геолокацию на карточке качества воздуха. Клиент округляет координаты, сервер запрашивает оценку US AQI, PM2.5 и PM10 по приблизительному местоположению. Бесплатный endpoint Open-Meteo предназначен для использования на условиях сервиса. Проверь условия перед любым публичным или коммерческим использованием. [Условия Open-Meteo](https://open-meteo.com/en/terms)
- В AI Assistant справочный режим доступен сразу. Для маршрутизации тем локальной моделью запусти Ollama без облачных функций на 127.0.0.1:11434 и задай ASSISTANT_LOCAL_MODEL с именем установленной модели. Модель получает только названия разрешённых тем, а ответ собирается из проверенных текстов. Сообщения хранятся в БД SmartHealth. [Локальный режим Ollama](https://docs.ollama.com/faq)
- Для живых push нужен Expo/EAS Project ID (EXPO_PUBLIC_EAS_PROJECT_ID) и конфигурация доставки FCM/APNs нативной сборки. Зарегистрируй тестовый телефон в настройках приложения. Включай EXPO_PUSH_ENABLED=1 только после настройки. Если в проекте Expo включена защита push API, задай EXPO_PUSH_ACCESS_TOKEN только на backend. В push отправляется общий текст, содержимое доступно в приложении. [Expo Push](https://docs.expo.dev/push-notifications/push-notifications-setup/)
- SOS поступает через подписанное событие от физической кнопки. Для проверки доверенные контакты с их согласия добавляются в настройках. SOS_EMAIL_ENABLED=1 включает отправку через настроенный Brevo. Статус «принято почтовым сервисом» подтверждает приём запроса. Успешную доставку нужно проверить отдельно. Физический сценарий описан в [firmware/README.md](firmware/README.md).

## Тесты

```bash
.\.venv\Scripts\python.exe -m pip install pytest
.\.venv\Scripts\python.exe -B -m pytest -q
.\.venv\Scripts\python.exe -B -m scripts.check_postgresql
```

PostgreSQL-проверка создаёт новую БД с именем smarthealth_mvp_test_*, принимает только loopback-хост и сохраняет БД для диагностики. Для выполнения нужна локальная роль с правом CREATE DATABASE. Скрипт применяет миграции к новой БД и проверяет сохранение строки, созданной на ревизии checkpoint.

В frontend/ проверь npm run lint и npm run build. В mobile/ проверь npm run lint, npx tsc --noEmit, node --test tests/ble-protocol.test.mjs и npx expo export --platform web. Expo export для Android и iOS проверяет JS-бандлы. Для проверки BLE, биометрии, Google и push дополнительно нужны установленные и подписанные нативные сборки.

Перед релизом проверь доверенные прокси Render. Значение FORWARDED_ALLOW_IPS в Uvicorn должно перечислять только фактические доверенные прокси. Проверь по запросам с разных клиентов, что приложение видит реальный IP и что недоверенный клиент не может подменить его своим заголовком. Согласуй этот шаг отдельно.

## Новые API

| Область | Маршруты |
| --- | --- |
| Регистрация и Google | `POST /auth/register` выдаёт нейтральный ответ, `POST /auth/register/confirm` завершает регистрацию. Для Google доступны `POST /auth/google`, `POST /auth/google/challenge`, `POST /auth/google/link` и `POST /auth/google/link/challenge`. |
| Активность | `GET /activity`, `PUT /activity/settings`, `PUT /activity/steps` |
| Воздух и помощник | `POST /air-quality`, `GET /assistant/messages`, `POST /assistant/messages` |
| Аккаунт | `GET /settings`, `PUT /settings`, `POST /settings/password` |
| Браслет и SOS | `POST /bracelets/{id}/device-events`, `POST /bracelets/{id}/connection`, `GET /sos/events`, `GET /sos/contacts`, `POST /sos/contacts`, `DELETE /sos/contacts/{id}` |
| Push | `PUT /notifications/push-token`, `DELETE /notifications/push-token` |

## SmartHealth 2.0

### Ручное обновление локальной схемы

1. Сделай резервную копию базы средствами PostgreSQL и проверь восстановление в отдельной базе. Для репетиции запуска используй копию с отдельным именем.
2. Проверь, что `DB_HOST` указывает на локальный PostgreSQL и имя `DB_NAME` соответствует выбранной базе. Ревизия `3ca910ea7a5b` добавляет поля и таблицы для отвязки, чатов и планировщика. История измерений и прежние чаты сохраняются.
3. Из корня выполни `./.venv/Scripts/python.exe -m alembic current`, `./.venv/Scripts/python.exe -m alembic upgrade head` и ещё раз `./.venv/Scripts/python.exe -m alembic current`. Запуск сервера в обычном локальном процессе описан выше. Миграционные тесты запускаются командой `./.venv/Scripts/python.exe -B -m scripts.check_postgresql` и создают отдельную БД.

Запуск контейнера поднимает сервер без автоматического обновления схемы. Для локального Compose после проверки имени базы и резервной копии запусти `docker compose up -d db`, выполни `docker compose run --rm api python -m alembic upgrade head`, затем запусти API командой `docker compose up api`.

### Локальный AI и Gemini Live

- Для личного текстового чата запусти Ollama на `127.0.0.1:11434` с `OLLAMA_NO_CLOUD=1` и установленной локальной моделью. На backend задай `AI_PROVIDER=ollama` и `AI_LOCAL_TEXT_MODEL`. Новый чат использует эту модель. Без конфигурации доступен явно помеченный справочный режим.
- Для теста Live создай отдельный бесплатный проект и ключ в Google AI Studio. Проверь, что оплата отключена. В корневом серверном `.env` укажи `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL=gemini-3.8-live` и `GEMINI_DEMO_ENABLED=1`. Перезапусти локальный API, открой AI, дай согласие на отправку примера и выбери тему. Backend отправляет текст из фиксированного списка и выбранный язык, а возвращает транскрипцию. Ключ и закрытые данные остаются на сервере.
- Google публикует пределы 131 072 входных и 65 536 выходных токенов модели. Gemini 3.8 Live принимает аудио, изображения и текст. WebSocket для этой модели поддерживает режим ответа `AUDIO` и текстовую транскрипцию. Протокол предусматривает компрессию контекста и восстановление сессии. Без компрессии типовые пределы сессии — 15 минут для аудио и 2 минуты для аудио с видео, соединение живёт около 10 минут. Актуальные проектные квоты проверяются в AI Studio. Тест открывает одну короткую сессию на пример, приложение допускает до двух одновременных Live-вызовов на процесс. Свободный ввод и звук из микрофона в Google не отправляются.
- Для аудио Live использует 16-битный PCM little-endian. Нативная частота входного аудио 16 кГц, выходного 24 кГц. [Форматы аудио](https://aistudio.google.com/docs/live-api/capabilities#audio-formats)
- Браузерная диктовка требует установленного пакета языка и поддержки локального распознавания в браузере. Распознанный текст можно проверить в поле ввода перед отправкой. Нативный микрофон и продолжительная голосовая сессия Gemini ожидают реализации.

[Модель и Free Tier](https://aistudio.google.com/docs/models/gemini-3.8-live) · [Ограничения проекта](https://aistudio.google.com/docs/rate-limits) · [Сессии Live](https://aistudio.google.com/docs/live-api/session-management) · [Транскрипция и протокол](https://aistudio.google.com/api-reference/live) · [Условия обработки данных](https://aistudio.google.com/docs/terms)

### Права и маршруты

| Область | Маршруты |
| --- | --- |
| История здоровья | `GET /bracelets/{id}/health-summary` с параметрами `metric`, `period`, `day`, `offset` |
| Браслет и уведомления | `GET /bracelets/capabilities`, `POST /bracelets/{id}/detach`, `GET /notifications/unread-count` |
| Планировщик | `GET /planner/day`, `POST /planner/entries`, `PUT /planner/entries/{id}`, `DELETE /planner/entries/{id}?version=…`, `PUT /planner/habits/{id}/days/{day}`, `GET /planner/overview`, `POST /planner/weekly-review` |
| Чаты и Live | `GET /assistant/capabilities`, `GET /assistant/chats`, `POST /assistant/chats`, `PATCH /assistant/chats/{id}`, `DELETE /assistant/chats/{id}`, `GET /assistant/chats/{id}/messages`, `POST /assistant/chats/{id}/messages`, `POST /assistant/gemini-demo` |

Тестовые записи браслетов доступны только при явном локальном флаге `SMARTHEALTH_TEST_BRACELETS=1`. Для доверенной регистрации проверенного устройства на loopback используйте `python -m scripts.enroll_device path/to/public.pem --owner-id ID --provision-serial SERIAL`. Команда привязывает серийный номер к аккаунту и сохраняет публичный ключ. После отвязки приём пакетов по этому устройству прекращается, история остаётся.

## Безопасные зоны

Открой «Профиль → Безопасные зоны» в Vite или Expo. Центр можно выбрать на карте OpenStreetMap, по текущему местоположению или ввести координаты вручную. Удаление архивирует зону, сохраняя события. Миграция `79b21e6c5d09` добавляет историю переходов и переносит связь существующих зон с владельцем через браслет. Старые маршруты `/bracelets/{id}/geofence` и история местоположений остаются доступны. Обновление рабочей локальной схемы выполняется вручную по инструкции выше.

Отслеживание нужно включить явно. Один активный телефон или браузер на аккаунт проверяет все включённые зоны. Первый уверенный результат устанавливает исходное положение. Для перехода нужны три уверенные точки за 12 секунд или дольше с учётом заявленной GPS-погрешности и буфера вокруг границы. Точки обычного отслеживания не добавляются в журнал координат. Приложение сохраняет только подтверждённые события и уведомления. При отсутствии связи немедленное оповещение недоступно.

- **Expo Web и Vite.** С включённой геолокацией проверка работает в видимой вкладке по HTTPS или на localhost. При выходе появляется баннер. Вибрация и системное уведомление зависят от браузера, устройства и разрешений.
- **Android и iOS.** Установи новую development build. Фоновый режим использует Expo Location и TaskManager. Браузер и Expo Go ограничены возможностями переднего плана. Разреши уведомления и точную геолокацию, затем выбери «Включить в фоне». На Android 11 и новее фоновое разрешение включается через системные настройки. Фоновый режим Android использует сервис с постоянным системным уведомлением. На iOS нужен доступ «Всегда». Если ранее выбрано «Разрешить один раз», настрой доступ в системе.
- **Доставка на телефон.** Открытая нативная сборка вызывает вибрацию телефона и показывает баннер. В фоне уведомление отправляется локально через свой Android-канал с вибрацией или через системное уведомление iOS. Звук и вибрация в фоне зависят от настроек устройства. Для выхода по старому маршруту координат браслета используется существующая push-доставка при её настройке. Команды вибрации браслету не отправляются.
- **Границы фоновой работы.** Проверка зависит от сети, разрешений, активного JWT и правил энергосбережения ОС. По истечении JWT войди снова и включи отслеживание. После принудительного завершения приложения автоматическое возобновление этого режима не гарантируется. Проверь на реальных телефонах переход при открытом приложении, со свёрнутым приложением, под блокировкой экрана, после отзыва разрешения и после выхода из аккаунта.

Доступны `GET/POST /geofences`, `PUT/DELETE /geofences/{id}`, `GET /geofences/events`, `POST /geofences/monitor`, `DELETE /geofences/monitor/{id}` и `POST /geofences/positions`. Проверки схемы и изоляции запускаются через `python -B -m scripts.check_postgresql` на отдельной базе.

[Expo Location SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/location/) · [Фоновая геолокация Android](https://developer.android.com/develop/sensors-and-location/location/permissions/background) · [Правила использования карт OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/)
