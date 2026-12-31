from collections.abc import Callable
from datetime import datetime

# Returns the current time. Code that waits for the office lock takes this function, not a time, so
# that it can read the time after the wait. Routes get it as `Clock` from office/dependencies.py.
ClockFunction = Callable[[], datetime]
