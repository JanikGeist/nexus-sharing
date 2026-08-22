/**
 * Resource types whose grantees form a group that is meant to know about each
 * other, so any grantee may list the other grantees (see
 * SharesService.listMembersForGrantee).
 *
 * This is deliberately NOT every resource type. A trip is collaborative — the
 * whole point is a group deciding together, and seeing who else is on it is
 * expected. A file or folder share is one-to-one delegation: the recipients
 * have no relationship to each other, and revealing "who else got this
 * document" would be a surprising disclosure, not a feature. Add a type here
 * only when co-visibility is genuinely part of what that resource means.
 */
export const COLLABORATIVE_RESOURCE_TYPES = ['trip'] as const;

export type CollaborativeResourceType = (typeof COLLABORATIVE_RESOURCE_TYPES)[number];

export function isCollaborativeResourceType(value: string): boolean {
  return (COLLABORATIVE_RESOURCE_TYPES as readonly string[]).includes(value);
}
