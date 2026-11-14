"""External providers. Each kind has a Protocol, a free default, and a fake for tests."""


class ProviderNotConfiguredError(RuntimeError):
    """Raised when the selected provider is missing an API key or is not built yet."""
