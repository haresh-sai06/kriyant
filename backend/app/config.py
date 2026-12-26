from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://kriyant:kriyant_dev_password@localhost:5432/kriyant"
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"

    demo_mock_ai: bool = True
    embedded_worker: bool = False
    worker_poll_interval_seconds: float = 2.0
    worker_max_gap_seconds: int = 15

    sarvam_api_key: str = "your_sarvam_api_key_here"
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_token_factory_base_url: str = "https://api.sarvam.ai/v2"

    sarvam_saaras_model: str = "saaras:v3"
    sarvam_105b_model: str = "sarvam-105b"
    sarvam_token_factory_model: str = "gemma4"
    sarvam_bulbul_model: str = "bulbul:v3"
    sarvam_bulbul_speaker: str = "kavitha"

    @property
    def normalized_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg" not in url:
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def has_live_sarvam_key(self) -> bool:
        key = (self.sarvam_api_key or "").strip()
        if not key:
            return False
        lower = key.lower()
        if "placeholder" in lower or "your_sarvam" in lower or lower.startswith("changeme"):
            return False
        return not self.demo_mock_ai


@lru_cache
def get_settings() -> Settings:
    return Settings()
