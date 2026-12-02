import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

/** The most resources one batch may name: one page of a caller's list. */
export const MAX_ROSTER_RESOURCES = 200;

export class RosterResourceDto {
  @IsString()
  @IsIn(["file", "folder", "trip", "room"])
  @MaxLength(50)
  resourceType!: string;

  @IsUUID()
  resourceId!: string;
}

/**
 * "Who is on each of these?", for a caller rendering a list of resources: the
 * batch form of InternalListSharesQueryDto. A body rather than a query string
 * because two hundred (type, id) pairs do not fit in a URL comfortably.
 */
export class InternalRostersDto {
  @IsArray()
  @ArrayMaxSize(MAX_ROSTER_RESOURCES)
  @ValidateNested({ each: true })
  @Type(() => RosterResourceDto)
  resources!: RosterResourceDto[];

  /** How many members to return per resource; the count covers the rest. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  firstMembers?: number;
}
