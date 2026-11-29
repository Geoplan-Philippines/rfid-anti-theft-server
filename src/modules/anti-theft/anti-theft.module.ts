import { Module } from '@nestjs/common';
import { AntiTheftService } from './anti-theft.service';
import { AntiTheftController } from './anti-theft.controller';
import { IgnoredPrefixesModule } from '../ignored-prefixes/ignored-prefixes.module';

@Module({
  imports: [IgnoredPrefixesModule],
  controllers: [AntiTheftController],
  providers: [AntiTheftService],
})
export class AntiTheftModule {}
