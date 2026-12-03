import { dominantPrefix, normalizeCode, parseRefs, usedByMap } from './frac-studio-refs.util'

const codes = (input: string, prefix = '') => parseRefs(input, prefix).map(r => r.code)

describe('frac-studio-refs.util', () => {
  describe('normalizeCode', () => {
    it.each([
      ['anm 03', 'ANM3'],
      [' c12 ', 'C12'],
      ['C30', 'C30'],
      ['C000', 'C0'],
      ['C0', 'C0'],
      ['Role-1', 'ROLE-1'],
      ['12', '12'],
    ])('normalizes %p to %p', (input, expected) => {
      expect(normalizeCode(input)).toBe(expected)
    })

    it('stays fast on a long run of zeros that does not match', () => {
      const start = Date.now()
      expect(normalizeCode(`ANM${'0'.repeat(50000)}X`)).toBe(`ANM${'0'.repeat(50000)}X`)
      expect(Date.now() - start).toBeLessThan(100)
    })
  })

  describe('dominantPrefix', () => {
    it('returns the most common letter prefix', () => {
      expect(dominantPrefix(['ANM1', 'anm2', 'C3', 'x'])).toBe('ANM')
    })

    it('returns an empty string when no code has a prefix', () => {
      expect(dominantPrefix([])).toBe('')
      expect(dominantPrefix(['12', 'abc'])).toBe('')
    })
  })

  describe('parseRefs', () => {
    it('returns nothing for empty input', () => {
      expect(parseRefs(null)).toEqual([])
      expect(parseRefs(undefined)).toEqual([])
      expect(parseRefs('')).toEqual([])
    })

    it('reads a single code without a level', () => {
      expect(parseRefs('C12')).toEqual([{ code: 'C12', level: null }])
    })

    it.each([
      ['C12@L3', 3],
      ['C12 L3', 3],
      ['C12L3', 3],
      ['c12 @ level 4', 4],
      ['C12  @  L2', 2],
    ])('reads the level in %p', (input, level) => {
      expect(parseRefs(input)).toEqual([{ code: 'C12', level }])
    })

    it.each([
      ['ME50L2-L5'],
      ['ME50 @ L2 - L5'],
      ['ME50 LEVEL 2 - LEVEL 5'],
    ])('reads a level range %p as the highest level', input => {
      expect(parseRefs(input)).toEqual([{ code: 'ME50', level: 5 }])
    })

    it.each([
      ['C3-C6'],
      ['C3-6'],
      ['C6-C3'],
      ['C3 – C6'],
    ])('expands the code range %p', input => {
      expect(codes(input)).toEqual(['C3', 'C4', 'C5', 'C6'])
    })

    it('caps a range at 80 codes', () => {
      const out = codes('C1-C200')
      expect(out.length).toBe(80)
      expect(out[79]).toBe('C80')
    })

    it('treats codes with different prefixes as two singles, not a range', () => {
      expect(codes('C3-D5')).toEqual(['C3', 'D5'])
    })

    it('expands bare numbers with the given prefix and ignores them without one', () => {
      expect(codes('3, 5-7', 'ANM')).toEqual(['ANM3', 'ANM5', 'ANM6', 'ANM7'])
      expect(codes('3, 5-7')).toEqual([])
    })

    it('never treats L as a code prefix', () => {
      expect(parseRefs('L5')).toEqual([])
      expect(parseRefs('L2-L5')).toEqual([])
    })

    it('keeps only the first occurrence of a code', () => {
      expect(parseRefs('C3, c03, C3@L2')).toEqual([{ code: 'C3', level: null }])
    })

    it('skips characters that cannot start a code', () => {
      expect(codes('see: C1; (C2)')).toEqual(['C1', 'C2'])
    })
  })

  describe('usedByMap', () => {
    const frac = (codePrefix: string) => ({
      codePrefix,
      competencies: [{ code: 'ANM1' }, { code: 'ANM2' }],
      roles: [
        { activities: [{ code: 'A1', comp: '1, ANM2' }, { code: 'A2', comp: 'ANM2' }] },
        { activities: [{ code: 'A3', comp: '' }] },
      ],
    }) as unknown as Parameters<typeof usedByMap>[0]

    it('maps each competency to the activities that use it, using the dominant prefix', () => {
      const used = usedByMap(frac(''))
      expect(used.get('ANM1')).toEqual(['A1'])
      expect(used.get('ANM2')).toEqual(['A1', 'A2'])
      expect(used.size).toBe(2)
    })

    it('prefers the FRAC code prefix for bare numbers', () => {
      expect(usedByMap(frac('X')).get('X1')).toEqual(['A1'])
    })
  })
})
