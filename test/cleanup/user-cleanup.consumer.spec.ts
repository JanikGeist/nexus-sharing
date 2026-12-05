import type {
  ConsumerDefinition,
  MessageConsumers,
  ReceivedMessage,
} from "@nexusofconstructs/messaging";
import { PoisonMessageError } from "@nexusofconstructs/messaging";
import type { SharesService } from "../../src/shares/shares.service";
import type { LinksService } from "../../src/links/links.service";
import type { ResourceOwnerService } from "../../src/shares/resource-owner.service";
import {
  UserCleanupConsumer,
  toUserDeleted,
  type UserDeleted,
} from "../../src/cleanup/user-cleanup.consumer";

describe("UserCleanupConsumer", () => {
  it("removes the user’s shares, links and owner records on sharing.user-cleanup", async () => {
    let definition: ConsumerDefinition<UserDeleted> | undefined;
    const consumers = {
      register: jest.fn(async (d: ConsumerDefinition<UserDeleted>) => {
        definition = d;
      }),
    } as unknown as MessageConsumers;
    const shares = { removeAllForUser: jest.fn().mockResolvedValue(3) };
    const links = { removeAllForUser: jest.fn().mockResolvedValue(1) };
    const owners = { removeAllForUser: jest.fn().mockResolvedValue(2) };
    await new UserCleanupConsumer(
      consumers,
      shares as unknown as SharesService,
      links as unknown as LinksService,
      owners as unknown as ResourceOwnerService,
    ).onModuleInit();

    expect(definition!.purpose).toBe("user-cleanup");
    expect(definition!.bindings).toEqual([
      { exchange: "nexus.events", routingKey: "user.user.deleted" },
    ]);
    const tx = { name: "tx" };
    await definition!.handle({
      data: { userId: "sub-1" },
      tx,
    } as unknown as ReceivedMessage<UserDeleted>);
    expect(shares.removeAllForUser).toHaveBeenCalledWith(tx, "sub-1");
    expect(links.removeAllForUser).toHaveBeenCalledWith(tx, "sub-1");
    expect(owners.removeAllForUser).toHaveBeenCalledWith(tx, "sub-1");
  });

  it("parks an event without a userId", () => {
    expect(() => toUserDeleted({ userId: 7 })).toThrow(PoisonMessageError);
  });
});
