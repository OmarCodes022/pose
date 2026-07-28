import { addressLine, zoneFrom } from './address';

describe('addressLine', () => {
  it('joins street, zip and city with the design punctuation', () => {
    expect(addressLine('12 rue des Lilas', '75011', 'Paris')).toBe('12 rue des Lilas, 75011 Paris');
  });

  it('drops a missing zip, keeping the street/city comma', () => {
    expect(addressLine('12 rue des Lilas', null, 'Paris')).toBe('12 rue des Lilas, Paris');
  });

  it('drops a missing city, keeping just the zip in the tail', () => {
    expect(addressLine('12 rue des Lilas', '75011', null)).toBe('12 rue des Lilas, 75011');
  });

  it('renders the street alone when zip and city are both absent', () => {
    expect(addressLine('12 rue des Lilas', null, null)).toBe('12 rue des Lilas');
  });

  it('renders just the tail when the street is missing', () => {
    expect(addressLine(null, '75011', 'Paris')).toBe('75011 Paris');
  });

  it('returns "" when every part is empty, null or undefined', () => {
    expect(addressLine('', '', '')).toBe('');
    expect(addressLine(null, null, null)).toBe('');
    expect(addressLine(undefined, undefined, undefined)).toBe('');
  });

  it('returns "" for whitespace-only parts (never a bare comma or space)', () => {
    expect(addressLine('   ', '  ', '  ')).toBe('');
  });

  it('trims surrounding whitespace on every part before joining, mirroring the backend', () => {
    expect(addressLine('  12 rue des Lilas  ', ' 75011 ', ' Paris ')).toBe('12 rue des Lilas, 75011 Paris');
  });
});

describe('zoneFrom', () => {
  it('maps 75001 to the 1er (special-cased, not "1e")', () => {
    expect(zoneFrom('75001', 'Paris')).toBe('Paris 1er');
  });

  it('maps 75011 to 11e', () => {
    expect(zoneFrom('75011', 'Paris')).toBe('Paris 11e');
  });

  it('maps 75020 to 20e (top of the valid range)', () => {
    expect(zoneFrom('75020', 'Paris')).toBe('Paris 20e');
  });

  it('ignores internal whitespace in the postcode', () => {
    expect(zoneFrom('75 011', 'Paris')).toBe('Paris 11e');
  });

  it('falls back to the city for an out-of-range arrondissement (00)', () => {
    expect(zoneFrom('75000', 'Paris')).toBe('Paris');
  });

  it('falls back to the city for an out-of-range arrondissement (>20)', () => {
    expect(zoneFrom('75099', 'Paris')).toBe('Paris');
  });

  it('falls back to the city for a non-Paris postcode', () => {
    expect(zoneFrom('69001', 'Lyon')).toBe('Lyon');
  });

  it('falls back to "" when there is no zip and no city', () => {
    expect(zoneFrom(null, null)).toBe('');
  });

  it('falls back to "" when the city is whitespace-only', () => {
    expect(zoneFrom(null, '   ')).toBe('');
  });

  it('trims the city fallback', () => {
    expect(zoneFrom('', '  Lyon  ')).toBe('Lyon');
  });

  it('treats a null zip like a missing one, not a crash', () => {
    expect(zoneFrom(undefined, 'Marseille')).toBe('Marseille');
  });
});
