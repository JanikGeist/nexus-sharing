import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateShareDto {
  @IsString()
  @IsIn(['file', 'folder', 'trip'])
  @MaxLength(50)
  resourceType!: string;

  @IsString()
  @MaxLength(36)
  resourceId!: string;

  @IsString()
  @MaxLength(150)
  granteeUsername!: string;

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
  expiresAt?: string;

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
  message?: string;
}
