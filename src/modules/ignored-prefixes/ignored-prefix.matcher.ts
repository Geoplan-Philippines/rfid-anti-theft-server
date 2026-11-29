import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../core/database/prisma.service';

// A change made through this server is seen at once (see forgetPrefixes). The TTL only bounds how long a change made by
// another server instance, or straight in the database, can go unnoticed.
export const PREFIX_CACHE_TTL_MS = 10_000;

type PrefixCache = {
  prefixes: Promise<string[]>;
  expiresAt: number;
};

/** Answers "does this EPC start with an ignored prefix?" from memory, so the gate check stays inside its 800 ms. */
@Injectable()
export class IgnoredPrefixMatcher {
  private cache: PrefixCache | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Expects a normalized EPC. */
  async isEpcIgnored(normalizedEpc: string): Promise<boolean> {
    return (await this.findIgnoredEpcs([normalizedEpc])).has(normalizedEpc);
  }

  /** The given EPCs that start with an ignored prefix. Expects normalized EPCs. */
  async findIgnoredEpcs(normalizedEpcs: string[]): Promise<Set<string>> {
    const prefixes = await this.getPrefixes();
    return new Set(normalizedEpcs.filter((epc) => prefixes.some((prefix) => epc.startsWith(prefix))));
  }

  /** Makes the next match read the database again. Call after every write, once it has committed. */
  forgetPrefixes(): void {
    this.cache = null;
  }

  // The promise itself is cached, so checks that arrive during a load share it. A load that forgetPrefixes overtook is
  // no longer referenced here and cannot put old prefixes back. A failed load is dropped, so the next check retries.
  private getPrefixes(): Promise<string[]> {
    if (this.cache && Date.now() < this.cache.expiresAt) {
      return this.cache.prefixes;
    }

    const loading: PrefixCache = { prefixes: this.loadPrefixes(), expiresAt: Date.now() + PREFIX_CACHE_TTL_MS };
    this.cache = loading;
    loading.prefixes.catch(() => {
      if (this.cache === loading) {
        this.cache = null;
      }
    });

    return loading.prefixes;
  }

  private async loadPrefixes(): Promise<string[]> {
    const rows = await this.prisma.ignoredPrefix.findMany({ select: { prefix: true } });
    return rows.map((row) => row.prefix);
  }
}
