"""External providers. Each kind has a Protocol, a free default, and a fake for tests."""


class ProviderNotConfiguredError(RuntimeError):
    """The selected provider is missing an API key or is not built yet."""


class ProviderError(RuntimeError):
    """The provider answered with an error or something we could not parse."""
