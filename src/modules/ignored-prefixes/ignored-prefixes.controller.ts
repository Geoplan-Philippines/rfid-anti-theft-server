import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import type { IgnoredPrefix } from '@prisma/client';

import { PaginationQueryDTO } from '../../common/dto/pagination-query.dto';
import type { PaginatedResponse } from '../../common/responses/paginated-api.response';
import { PassportJwtGuard } from '../auth/guards/passport-jwt.guard';
import { CreateIgnoredPrefixDTO } from './dto/create-ignored-prefix.dto';
import { UpdateIgnoredPrefixDTO } from './dto/update-ignored-prefix.dto';
import { IgnoredPrefixesService } from './ignored-prefixes.service';

@Controller('anti-theft/ignored-prefixes')
@UseGuards(PassportJwtGuard)
export class IgnoredPrefixesController {
  constructor(private readonly ignoredPrefixesService: IgnoredPrefixesService) {}

  @Get()
  async getIgnoredPrefixes(@Query() query: PaginationQueryDTO): Promise<PaginatedResponse<IgnoredPrefix>> {
    return this.ignoredPrefixesService.getIgnoredPrefixes(query);
  }

  @Get(':id')
  async getIgnoredPrefix(@Param('id', ParseUUIDPipe) id: string): Promise<IgnoredPrefix> {
    return this.ignoredPrefixesService.getIgnoredPrefix(id);
  }

  @Post()
  async createIgnoredPrefix(@Body() body: CreateIgnoredPrefixDTO): Promise<IgnoredPrefix> {
    return this.ignoredPrefixesService.createIgnoredPrefix(body);
  }

  @Patch(':id')
  async updateIgnoredPrefix(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateIgnoredPrefixDTO,
  ): Promise<IgnoredPrefix> {
    return this.ignoredPrefixesService.updateIgnoredPrefix(id, body);
  }

  @Delete(':id')
  async deleteIgnoredPrefix(@Param('id', ParseUUIDPipe) id: string): Promise<IgnoredPrefix> {
    return this.ignoredPrefixesService.deleteIgnoredPrefix(id);
  }
}
