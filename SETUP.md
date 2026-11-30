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
