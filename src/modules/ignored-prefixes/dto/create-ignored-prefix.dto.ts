import { IsEpcPrefix, IsPrefixNote } from './ignored-prefix-fields';

export class CreateIgnoredPrefixDTO {
  @IsEpcPrefix()
  prefix!: string;

  @IsPrefixNote()
  note?: string | null;
}
