"""
app/core/config.py
------------------
Centralised application settings.

All values are read from environment variables (via python-dotenv / OS env).
Using Pydantic BaseSettings ensures:
  - Type-checked values at startup.
  - A single, shareable `settings` singleton throughout the app.
  - Zero scattered `os.getenv()` calls in business code.
"""

from functools import lru_cache
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Application-wide settings loaded from the .env file or environment."""

    # -----------------------------------------------------------------
    # Database
    # -----------------------------------------------------------------
    DATABASE_URL: str = "postgresql://saf_user:saf_password@localhost/saf_platform"

    # -----------------------------------------------------------------
    # LLM Provider ('ollama' | 'gemini')
    # -----------------------------------------------------------------
    LLM_PROVIDER: str = "ollama"

    # -----------------------------------------------------------------
    # Gemini API
    # -----------------------------------------------------------------
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"

    # -----------------------------------------------------------------
    # Ollama – vision models tried in order until one succeeds.
    # -----------------------------------------------------------------
    # Vision models tried in order until one succeeds.
    # qwen2.5vl:3b is fast (~20s); minicpm-v is accurate but ~20-25s;
    # qwen2.5vl:7b is accurate but very slow (~125s+) — last resort.
    OLLAMA_VISION_MODELS: list[str] = [
        "qwen2.5vl:3b",
        "minicpm-v",
        "qwen2.5vl:7b",
    ]
    # Text LLM fallback – lighter on RAM, uses pdfplumber-extracted text.
    OLLAMA_TEXT_MODELS: list[str] = ["qwen2.5:3b", "qwen2.5:7b"]

    # -----------------------------------------------------------------
    # Upload directories
    # -----------------------------------------------------------------
    UPLOADS_ROOT: str = "uploads"
    CERTIFICATES_UPLOAD_DIR: str = "uploads/certificates"
    CONTRACTS_UPLOAD_DIR: str = "uploads/contracts"
    DELIVERIES_UPLOAD_DIR: str = "uploads/deliveries"

    # -----------------------------------------------------------------
    # File upload limits
    # -----------------------------------------------------------------
    ALLOWED_SPREADSHEET_EXTENSIONS: tuple[str, ...] = (".csv", ".xls", ".xlsx")
    ALLOWED_CERTIFICATE_EXTENSIONS: tuple[str, ...] = (".pdf", ".PDF")

    # -----------------------------------------------------------------
    # JWT Authentication
    # -----------------------------------------------------------------
    # Generate a strong key with: openssl rand -hex 32
    SECRET_KEY: str = "CHANGE_ME_IN_PRODUCTION_USE_openssl_rand_hex_32"
    ALGORITHM: str = "HS256"
    # Token lifetime in minutes (8 hours for a full working day)
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480

    # -----------------------------------------------------------------
    # CORS — restrict to your actual origins in production
    # -----------------------------------------------------------------
    CORS_ALLOWED_ORIGINS: str = "http://localhost:5173,http://localhost:3000,http://localhost:8000"

    # -----------------------------------------------------------------
    # AWS (S3 file storage — Phase 2)
    # -----------------------------------------------------------------
    # Set S3_ENABLED=true in production. When false the app stores files
    # locally on disk (same as before) — graceful degradation for local dev.
    S3_ENABLED: bool = False
    AWS_REGION: str = "eu-central-1"
    S3_BUCKET_NAME: str = ""
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""

    # ── Configuration ──

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        # Allow list values from environment as comma-separated strings,
        # e.g.: OLLAMA_VISION_MODELS=minicpm-v,qwen2.5vl:3b
        extra = "ignore"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """
    Return the cached Settings singleton.

    Use this instead of instantiating Settings() directly so the .env file
    is only read once per process start.

    Example::

        from app.core.config import get_settings
        settings = get_settings()
    """
    return Settings()
