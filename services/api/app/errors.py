"""What the student sees when a provider fails. Raw provider errors only go to the logs."""

from typing import Literal

from app.providers import ProviderError, ProviderNotConfiguredError

ErrorCode = Literal["not_configured", "provider_down"]

MESSAGES: dict[ErrorCode, str] = {
    "not_configured": "The tutor isn't set up yet: an API key is missing on the server.",
    "provider_down": "The tutor's AI service isn't answering right now. Try again in a moment.",
}


def classify(e: ProviderError | ProviderNotConfiguredError) -> ErrorCode:
    return "not_configured" if isinstance(e, ProviderNotConfiguredError) else "provider_down"


def friendly(e: ProviderError | ProviderNotConfiguredError) -> dict[str, str]:
    code = classify(e)
    return {"type": "error", "code": code, "message": MESSAGES[code]}
