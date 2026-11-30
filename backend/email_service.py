import os

import httpx


BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"


def send_email(email: str, subject: str, content: str) -> None:
    headers = {
        "api-key": os.environ["BREVO_API_KEY"],
        "accept": "application/json",
        "content-type": "application/json",
    }

    payload = {
        "sender": {
            "name": os.environ["BREVO_SENDER_NAME"],
            "email": os.environ["BREVO_SENDER_EMAIL"],
        },
        "to": [{"email": email}],
        "subject": subject,
        "htmlContent": content,
    }

    response = httpx.post(
        BREVO_API_URL,
        headers=headers,
        json=payload,
        timeout=15.0,
    )
    response.raise_for_status()


def send_reset_email(email: str, code: str) -> None:
    content = f"""
        <div style="background:#F3F7F6;padding:30px;
                    font-family:Arial,sans-serif;">
            <div style="max-width:480px;margin:auto;
                        background:white;padding:30px;
                        border-radius:20px;">

                <h2 style="color:#087F73;">
                    SmartHealth
                </h2>

                <h2 style="color:#143442;">
                    Восстановление пароля
                </h2>

                <p>Ваш код подтверждения:</p>

                <div style="background:#EAF5F2;
                            color:#087F73;
                            font-size:36px;
                            font-weight:bold;
                            letter-spacing:8px;
                            text-align:center;
                            padding:20px;
                            border-radius:12px;">
                    {code}
                </div>

                <p>Код действителен 10 минут.</p>

                <p style="color:#64748B;">
                    Если вы не запрашивали восстановление
                    пароля, проигнорируйте это письмо.
                </p>

                <hr>

                <p style="color:#087F73;">
                    SmartHealth — забота о вашем здоровье.
                </p>
            </div>
        </div>
        """
    send_email(email, "SmartHealth — Восстановление пароля", content)
