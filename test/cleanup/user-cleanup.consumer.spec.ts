import type {
  ConsumerDefinition,
  MessageConsumers,
  ReceivedMessage,
} from "@janikgeist/nexus-messaging";
import { PoisonMessageError } from "@janikgeist/nexus-messaging";
import type { SharesService } from "../../src/shares/shares.service";
import type { LinksService } from "../../src/links/links.service";
import {
  UserCleanupConsumer,
  toUserDeleted,
  type UserDeleted,
} from "../../src/cleanup/user-cleanup.consumer";

describe("UserCleanupConsumer", () => {
  it("removes the user’s shares and links on sharing.user-cleanup", async () => {
    let definition: ConsumerDefinition<UserDeleted> | undefined;
    const consumers = {
      register: jest.fn(async (d: ConsumerDefinition<UserDeleted>) => {
        definition = d;
      }),
    } as unknown as MessageConsumers;
    const shares = { removeAllForUser: jest.fn().mockResolvedValue(3) };
    const links = { removeAllForUser: jest.fn().mockResolvedValue(1) };
    await new UserCleanupConsumer(
      consumers,
      shares as unknown as SharesService,
      links as unknown as LinksService,
    ).onModuleInit();

    expect(definition!.purpose).toBe("user-cleanup");
    expect(definition!.bindings).toEqual([
      { exchange: "nexus.events", routingKey: "user.user.deleted" },
    ]);
    await definition!.handle({
      data: { userId: "sub-1" },
    } as ReceivedMessage<UserDeleted>);
    expect(shares.removeAllForUser).toHaveBeenCalledWith("sub-1");
    expect(links.removeAllForUser).toHaveBeenCalledWith("sub-1");
  });

  it("parks an event without a userId", () => {
    expect(() => toUserDeleted({ userId: 7 })).toThrow(PoisonMessageError);
  });
});
