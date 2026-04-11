import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateLinkDto {
  @IsString()
  @IsIn(['file', 'folder'])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;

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
}
