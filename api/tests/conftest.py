from collections.abc import Iterator

import pytest

from tests.support import Api, open_api


@pytest.fixture
def api() -> Iterator[Api]:
    with open_api() as harness:
        yield harness
