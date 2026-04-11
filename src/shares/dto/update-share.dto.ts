import { IsBoolean, IsDateString, IsOptional } from 'class-validator';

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
}
