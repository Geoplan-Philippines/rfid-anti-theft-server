import { Module } from '@nestjs/common';
import { AlarmsController } from './alarms.controller';
import { AlarmsService } from './alarms.service';
import { CctvCaptureService } from './cctv-capture.service';
import { IgnoredPrefixesModule } from '../ignored-prefixes/ignored-prefixes.module';

@Module({
  imports: [IgnoredPrefixesModule],
  controllers: [AlarmsController],
  providers: [AlarmsService, CctvCaptureService],
})
export class AlarmsModule {}
