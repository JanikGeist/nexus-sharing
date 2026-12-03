import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, ValidateNested } from "class-validator";
import { AccessTokenRequestDto } from "./access-token-request.dto";

/** The most resources one batch may name: one page of a caller's list. */
export const MAX_ACCESS_TOKEN_RESOURCES = 200;

export class AccessTokensRequestDto {
  @IsArray()
  @ArrayMaxSize(MAX_ACCESS_TOKEN_RESOURCES)
  @ValidateNested({ each: true })
  @Type(() => AccessTokenRequestDto)
  resources!: AccessTokenRequestDto[];
}
