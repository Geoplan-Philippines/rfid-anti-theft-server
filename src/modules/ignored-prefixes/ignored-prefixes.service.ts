import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { type IgnoredPrefix, Prisma } from '@prisma/client';

import { PrismaService } from '../../core/database/prisma.service';
import type { PaginationQueryDTO } from '../../common/dto/pagination-query.dto';
import type { PaginatedResponse } from '../../common/responses/paginated-api.response';
import { CreateIgnoredPrefixDTO } from './dto/create-ignored-prefix.dto';
import { UpdateIgnoredPrefixDTO } from './dto/update-ignored-prefix.dto';
import { IgnoredPrefixMatcher } from './ignored-prefix.matcher';

const IGNORED_PREFIX_NOT_FOUND = 'Ignored prefix not found';

@Injectable()
export class IgnoredPrefixesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ignoredPrefixMatcher: IgnoredPrefixMatcher,
  ) {}

  async getIgnoredPrefixes(query: PaginationQueryDTO): Promise<PaginatedResponse<IgnoredPrefix>> {
    const { page, limit } = query;
    const [total, data] = await this.prisma.$transaction([
      this.prisma.ignoredPrefix.count(),
      this.prisma.ignoredPrefix.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { prefix: 'asc' },
      }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async getIgnoredPrefix(id: string): Promise<IgnoredPrefix> {
    const ignoredPrefix = await this.prisma.ignoredPrefix.findUnique({ where: { id } });
    if (!ignoredPrefix) {
      throw new NotFoundException(IGNORED_PREFIX_NOT_FOUND);
    }

    return ignoredPrefix;
  }

  async createIgnoredPrefix(body: CreateIgnoredPrefixDTO): Promise<IgnoredPrefix> {
    return this.writePrefix(
      () => this.prisma.ignoredPrefix.create({ data: { prefix: body.prefix, note: body.note || null } }),
      body.prefix,
    );
  }

  async updateIgnoredPrefix(id: string, body: UpdateIgnoredPrefixDTO): Promise<IgnoredPrefix> {
    return this.writePrefix(
      () =>
        this.prisma.ignoredPrefix.update({
          where: { id },
          data: {
            prefix: body.prefix,
            note: body.note === undefined ? undefined : body.note || null,
          },
        }),
      body.prefix,
    );
  }

  async deleteIgnoredPrefix(id: string): Promise<IgnoredPrefix> {
    return this.writePrefix(() => this.prisma.ignoredPrefix.delete({ where: { id } }));
  }

  // The cache is dropped even when the write fails: an error can arrive after the database has already committed.
  private async writePrefix(write: () => Promise<IgnoredPrefix>, prefix?: string): Promise<IgnoredPrefix> {
    try {
      return await write();
    } catch (error) {
      throw toIgnoredPrefixError(error, prefix);
    } finally {
      this.ignoredPrefixMatcher.forgetPrefixes();
    }
  }
}

/** Maps a taken prefix (P2002) to 409 and a missing row (P2025) to 404. */
function toIgnoredPrefixError(error: unknown, prefix?: string): unknown {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return error;
  }

  if (error.code === 'P2002' && prefix) {
    return new ConflictException(`Prefix "${prefix}" is already on the ignore list.`);
  }

  if (error.code === 'P2025') {
    return new NotFoundException(IGNORED_PREFIX_NOT_FOUND);
  }

  return error;
}
