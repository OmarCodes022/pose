"""The single studio-address formatter (design ADDRESS_CHANGE.md,
addrLine()). Both the API and agent_runner build the one-line address the
same way so what the AI sends, what the app shows and what a booking
snapshots are always identical.
"""


def format_address_line(street: str | None, zip_code: str | None, city: str | None) -> str:
    """"12 rue des Lilas, 75011 Paris" - zip then city as the tail, joined
    to the street by a comma. Empty parts drop out; all-empty returns "".
    """
    tail = " ".join(part.strip() for part in (zip_code, city) if part and part.strip())
    head = (street or "").strip()
    return ", ".join(part for part in (head, tail) if part)
