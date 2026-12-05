import type {
  ConsumerDefinition,
  MessageConsumers,
  MessageEnvelope,
  ReceivedMessage,
} from "@nexusofconstructs/messaging";
import { PoisonMessageError } from "@nexusofconstructs/messaging";
import type { SharesService } from "../../src/shares/shares.service";
import type { LinksService } from "../../src/links/links.service";
import {
  FileCleanupConsumer,
  toDeletedResource,
  type DeletedResource,
} from "../../src/cleanup/file-cleanup.consumer";

const envelope = (type: string) => ({ type }) as MessageEnvelope;

async function setup() {
  let definition: ConsumerDefinition<DeletedResource> | undefined;
  const consumers = {
    register: jest.fn(async (d: ConsumerDefinition<DeletedResource>) => {
      definition = d;
    }),
  } as unknown as MessageConsumers;
  const shares = { revokeAllForResource: jest.fn().mockResolvedValue(2) };
  const links = { revokeAllForResource: jest.fn().mockResolvedValue(1) };
  await new FileCleanupConsumer(
    consumers,
    shares as unknown as SharesService,
    links as unknown as LinksService,
  ).onModuleInit();
  return { definition: definition!, shares, links };
}

describe("FileCleanupConsumer", () => {
  it("consumes file and folder deletions on sharing.file-cleanup", async () => {
    const { definition } = await setup();
    expect(definition.purpose).toBe("file-cleanup");
    expect(definition.bindings).toEqual([
      { exchange: "nexus.events", routingKey: "files.file.deleted" },
      { exchange: "nexus.events", routingKey: "files.folder.deleted" },
    ]);
  });

  it("revokes every share and public link on the deleted resource", async () => {
    const { definition, shares, links } = await setup();

    const tx = { name: "tx" };
    await definition.handle({
      data: { resourceType: "folder", resourceId: "folder-1" },
      tx,
    } as unknown as ReceivedMessage<DeletedResource>);

    expect(shares.revokeAllForResource).toHaveBeenCalledWith(
      tx,
      "folder",
      "folder-1",
    );
    expect(links.revokeAllForResource).toHaveBeenCalledWith(
      tx,
      "folder",
      "folder-1",
    );
  });
});

describe("toDeletedResource", () => {
  it("reads a file id from files.file.deleted", () => {
    expect(
      toDeletedResource(
        { fileId: "f1", ownerUserId: "o" },
        envelope("files.file.deleted"),
      ),
    ).toEqual({ resourceType: "file", resourceId: "f1" });
  });

  it("reads a folder id from files.folder.deleted", () => {
    expect(
      toDeletedResource(
        { folderId: "d1", ownerUserId: "o" },
        envelope("files.folder.deleted"),
      ),
    ).toEqual({ resourceType: "folder", resourceId: "d1" });
  });

  it("parks an event without an id", () => {
    expect(() =>
      toDeletedResource({ folderId: "d1" }, envelope("files.file.deleted")),
    ).toThrow(PoisonMessageError);
  });
});
