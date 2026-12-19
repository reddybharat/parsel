"""Chat-specific exceptions."""


class UnknownThreadError(ValueError):
    def __init__(self, thread_id: str) -> None:
        self.thread_id = thread_id
        super().__init__(f"Unknown thread_id: {thread_id}")


class AIDisabledError(Exception):
    """Ask Parsel is off for this account."""


class AISettingsError(ValueError):
    """An Ask Parsel settings change that can't be applied; the message is user-facing."""
