import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class UpdateShareDto {
  @IsOptional()
  @IsBoolean()
  write?: boolean;

  @IsOptional()
  @IsBoolean()
  delete?: boolean;

  @IsOptional()
  @IsBoolean()
  modify?: boolean;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @IsOptional()
  @IsBoolean()
  notifyOnUpload?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyOnDelete?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyOnModify?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  notifyChannels?: string[];

  @IsOptional()
  @IsObject()
  notifyRateLimits?: Record<string, number | null>;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  message?: string | null;
}
