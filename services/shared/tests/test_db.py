from shared import get_connection, tenant_scope


def test_exports_are_importable():
    assert callable(get_connection)
    assert callable(tenant_scope)
