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
export const COLLABORATIVE_RESOURCE_TYPES = ["trip", "room"] as const;

export type CollaborativeResourceType =
  (typeof COLLABORATIVE_RESOURCE_TYPES)[number];

export function isCollaborativeResourceType(value: string): boolean {
  return (COLLABORATIVE_RESOURCE_TYPES as readonly string[]).includes(value);
}

/**
 * Resource types whose members may invite further members, rather than only the
 * owner being able to grant.
 *
 * Also deliberately NOT every collaborative type. A trip is collaborative but
 * still owner-granted: the person who planned it decides who comes along. A
 * chat room is different in kind — "add Anna to this conversation" is an
 * ordinary thing for any participant to do, and routing it through the room's
 * creator would make group chat unusable.
 *
 * This list is the entire blast radius of non-owner granting: a grantee holding
 * permGrant on a type that is not listed here is refused exactly as before, so
 * file and folder sharing are untouched by its existence.
 */
export const GROUP_RESOURCE_TYPES = ["room"] as const;

export type GroupResourceType = (typeof GROUP_RESOURCE_TYPES)[number];

export function isGroupResourceType(value: string): boolean {
  return (GROUP_RESOURCE_TYPES as readonly string[]).includes(value);
}

/**
 * Resource types whose owner is registered in the ResourceOwner table by the
 * service that creates them.
 *
 * This is the list of types that can be shared at all. Granting requires an
 * owner of record, and an owner of record only exists because some service
 * asserted it over a delegation-guarded route — so a type nobody has claimed is
 * unshareable rather than shareable by whoever asks first. That is the whole
 * point: this service cannot check an ownership claim made by a browser, so it
 * no longer accepts one.
 */
export const OWNED_RESOURCE_TYPES = ["file", "folder", "trip", "room"] as const;

export type OwnedResourceType = (typeof OWNED_RESOURCE_TYPES)[number];

export function isOwnedResourceType(value: string): boolean {
  return (OWNED_RESOURCE_TYPES as readonly string[]).includes(value);
}

/**
 * Which service may declare the owner of which type: the one that creates it.
 *
 * ALLOWED_CALLERS only says a service may call this one at all. Without this
 * map any of them could overwrite the owner of another service's resource, and
 * a registry row is what authorises granting.
 */
const RESOURCE_TYPE_AUTHORITIES: Readonly<
  Record<string, readonly OwnedResourceType[]>
> = {
  "nexus-files": ["file", "folder"],
  "nexus-vacations": ["trip"],
  "nexus-realtime": ["room"],
};

export function mayDeclareOwner(caller: string, resourceType: string): boolean {
  return (RESOURCE_TYPE_AUTHORITIES[caller] ?? []).some(
    (type) => type === resourceType,
  );
}
