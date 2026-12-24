from office.app import create_app
from office.logs import configure_logging

# uvicorn has applied its own logging config by the time it imports this module.
configure_logging()
app = create_app()
