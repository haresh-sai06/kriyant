from app.config import get_settings
from app.sarvam_client import SarvamClient


def get_sarvam_client() -> SarvamClient:
    return SarvamClient(get_settings())
