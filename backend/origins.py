import os


def allowed_origins() -> list[str]:
    defaults = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:8081",
        "http://127.0.0.1:8081",
        "https://smarthealth-mobile.onrender.com",
        "https://smarthealth-bracelet.onrender.com",
    ]
    extra = os.getenv("EXTRA_WEB_ORIGINS", "").split(",")
    return list(dict.fromkeys([*defaults, *(origin.strip() for origin in extra if origin.strip())]))
