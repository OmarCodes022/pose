from shared.address import format_address_line


def test_full_address():
    assert format_address_line("12 rue des Lilas", "75011", "Paris") == "12 rue des Lilas, 75011 Paris"


def test_zip_or_city_alone():
    assert format_address_line("12 rue des Lilas", "", "Paris") == "12 rue des Lilas, Paris"
    assert format_address_line("12 rue des Lilas", "75011", "") == "12 rue des Lilas, 75011"


def test_street_only():
    assert format_address_line("12 rue des Lilas", None, None) == "12 rue des Lilas"


def test_empty_is_blank():
    assert format_address_line(None, None, None) == ""
    assert format_address_line("  ", " ", "") == ""


def test_whitespace_trimmed():
    assert format_address_line("  12 rue des Lilas  ", " 75011 ", " Paris ") == "12 rue des Lilas, 75011 Paris"
