import { applyDecorators } from '@nestjs/common';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

import { normalizeEpc } from '../../../common/epc/normalize-epc';

// The gate check takes EPCs of at most 128 characters, so a longer prefix could never match one.
export const EPC_PREFIX_MAX_LENGTH = 128;
export const PREFIX_NOTE_MAX_LENGTH = 300;
const NORMALIZED_HEX = /^[0-9A-F]+$/;

function normalizePrefix({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? normalizeEpc(value) : value;
}

function trimText({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Normalized like an EPC before it is checked, so the rules below and the stored value see the same text. */
export function IsEpcPrefix(): PropertyDecorator {
  return applyDecorators(
    Transform(normalizePrefix),
    IsString({ message: 'Prefix must be text.' }),
    IsNotEmpty({ message: 'Prefix is required.' }),
    Matches(NORMALIZED_HEX, { message: 'Prefix must contain only hexadecimal characters (0-9, A-F).' }),
    MaxLength(EPC_PREFIX_MAX_LENGTH, { message: `Prefix must be ${EPC_PREFIX_MAX_LENGTH} characters or fewer.` }),
  );
}

/** Optional. A blank note is stored as null. */
export function IsPrefixNote(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Transform(trimText),
    IsString({ message: 'Note must be text.' }),
    MaxLength(PREFIX_NOTE_MAX_LENGTH, { message: `Note must be ${PREFIX_NOTE_MAX_LENGTH} characters or fewer.` }),
  );
}
