import logging
import sys

from app.core.config import settings


def setup_logging() -> None:
    logging.basicConfig(
        level=logging.DEBUG if settings.debug else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
        stream=sys.stdout,
        force=True,
    )
    # 第三方库的调试日志过于冗长
    for noisy in ("httpx", "httpcore", "asyncio", "aiormq", "urllib3"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
