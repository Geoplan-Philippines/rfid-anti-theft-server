import type { PrismaService } from '../../core/database/prisma.service';
import { IgnoredPrefixMatcher, PREFIX_CACHE_TTL_MS } from './ignored-prefix.matcher';

const UNIQLO_EPC = 'E28011700000020A1B2C3D4E';
const MUJI_EPC = '303515C10C2EAAD0E02DC883';

function rows(...prefixes: string[]): { prefix: string }[] {
  return prefixes.map((prefix) => ({ prefix }));
}

describe('IgnoredPrefixMatcher', () => {
  const findMany = jest.fn();
  let matcher: IgnoredPrefixMatcher;

  beforeEach(() => {
    findMany.mockReset();
    matcher = new IgnoredPrefixMatcher({ ignoredPrefix: { findMany } } as unknown as PrismaService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('matches an EPC that starts with any stored prefix, not one that only contains it', async () => {
    findMany.mockResolvedValue(rows('ABCD', 'E2801170'));

    await expect(matcher.findIgnoredEpcs([UNIQLO_EPC, MUJI_EPC, `FF${UNIQLO_EPC}`])).resolves.toEqual(new Set([UNIQLO_EPC]));
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);
    await expect(matcher.isEpcIgnored(MUJI_EPC)).resolves.toBe(false);
  });

  it('matches a prefix as long as the whole EPC, and not one longer than it', async () => {
    findMany.mockResolvedValue(rows(UNIQLO_EPC, `${MUJI_EPC}00`));

    await expect(matcher.findIgnoredEpcs([UNIQLO_EPC, MUJI_EPC])).resolves.toEqual(new Set([UNIQLO_EPC]));
  });

  it('ignores nothing when no prefix is stored', async () => {
    findMany.mockResolvedValue([]);

    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(false);
  });

  it('reads the database once for many checks, including checks that arrive while it is loading', async () => {
    findMany.mockResolvedValue(rows('E280'));

    await Promise.all([matcher.isEpcIgnored(UNIQLO_EPC), matcher.isEpcIgnored(MUJI_EPC)]);
    await matcher.isEpcIgnored(UNIQLO_EPC);

    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('reads again once the cache is older than its limit', async () => {
    jest.useFakeTimers();
    findMany.mockResolvedValueOnce(rows('E280')).mockResolvedValueOnce([]);

    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);
    jest.advanceTimersByTime(PREFIX_CACHE_TTL_MS - 1);
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);
    jest.advanceTimersByTime(1);
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(false);

    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('never keeps prefixes loaded from before a change', async () => {
    let finishOldLoad: (value: { prefix: string }[]) => void = () => undefined;
    findMany
      .mockReturnValueOnce(new Promise((resolve) => (finishOldLoad = resolve)))
      .mockResolvedValueOnce(rows('E280'));

    const checkBeforeChange = matcher.isEpcIgnored(UNIQLO_EPC);
    matcher.forgetPrefixes();
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);

    finishOldLoad([]);
    await expect(checkBeforeChange).resolves.toBe(false);
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('lets a failed load surface and retries on the next check', async () => {
    findMany.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce(rows('E280'));

    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).rejects.toThrow('connection lost');
    await expect(matcher.isEpcIgnored(UNIQLO_EPC)).resolves.toBe(true);
  });
});
