import { Module } from '@nestjs/common';

import { IgnoredPrefixMatcher } from './ignored-prefix.matcher';
import { IgnoredPrefixesController } from './ignored-prefixes.controller';
import { IgnoredPrefixesService } from './ignored-prefixes.service';

@Module({
  controllers: [IgnoredPrefixesController],
  providers: [IgnoredPrefixesService, IgnoredPrefixMatcher],
  exports: [IgnoredPrefixMatcher],
})
export class IgnoredPrefixesModule {}
