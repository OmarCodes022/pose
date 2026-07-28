// Structured-address derivations (ADDRESS_CHANGE.md sections 2-3). The
// tenant's address lives as four fields (street/city/zip/access notes);
// these are the only two values ever derived from them, so every screen
// calls these instead of re-joining strings itself.

// "12 rue des Lilas, 75011 Paris" - zip then city as the tail, joined to
// the street by a comma. Empty parts drop out; all-empty returns "" (never
// an em dash here - the caller renders its own "—" fallback). Ported 1:1
// from the backend's shared/address.py format_address_line, including its
// per-part .strip(), so the app and the API always agree.
export function addressLine(
  street: string | null | undefined,
  zip: string | null | undefined,
  city: string | null | undefined,
): string {
  const tail = [zip, city]
    .filter((part) => !!part && !!part.trim())
    .map((part) => (part as string).trim())
    .join(' ');
  const head = (street ?? '').trim();
  return [head, tail].filter(Boolean).join(', ');
}

// "Paris 11e" from a 750xx postcode (arrondissement 01-20), else the city
// name, else ''. A placeholder for real reverse geocoding (ADDRESS_CHANGE.md
// section 3): in production, geocode street+city+postcode once on save and
// store the returned administrative area - never infer a zone from a phone
// prefix, IP, or profile text.
export function zoneFrom(zip: string | null | undefined, city: string | null | undefined): string {
  const digits = (zip ?? '').replace(/\s/g, '');
  const match = /^75(\d{3})$/.exec(digits);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n >= 1 && n <= 20) return `Paris ${n === 1 ? '1er' : `${n}e`}`;
  }
  return (city ?? '').trim();
}
