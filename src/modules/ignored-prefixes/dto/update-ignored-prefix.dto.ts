import { ValidateIf } from 'class-validator';

import { IsEpcPrefix, IsPrefixNote } from './ignored-prefix-fields';

/** Omitted fields stay as they are; a blank or null note clears it. */
export class UpdateIgnoredPrefixDTO {
  // Not IsOptional: that would let null through, and a prefix can be changed but never cleared.
  @ValidateIf((_body, value) => value !== undefined)
  @IsEpcPrefix()
  prefix?: string;

  @IsPrefixNote()
  note?: string | null;
}
