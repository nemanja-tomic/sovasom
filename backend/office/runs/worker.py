from office.config import Settings
from office.logs import configure_logging
from office.notifications.delivery import WebPushTransport
from office.worker_loop import serve


def main():
    configure_logging()
    settings = Settings()
    serve("office-worker", settings, WebPushTransport(settings))
