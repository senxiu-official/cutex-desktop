import { expect, it, vi } from "vitest";
import { CutexClient, projectPictureBody, validProjectPicture } from "../src/index";

const version = "a".repeat(64);
const write = { expectedAuthorityEpoch: 2, expectedPresentationRevision: 3 };
const image = { content_type: "image/png" as const, data: "AQID" };
const picture = { image, mode: "original" as const };

it("only sends whitelisted fields and explicitly distinguishes restore from clearing a fallback", () => {
  expect(projectPictureBody("one", { ...write, picture: { ...picture, image: { ...image, file: "/private" } } } as never)).toEqual({
    schema: "cutex/human-management-project-icon-picture/v1", project_id: "one",
    expected_authority_epoch: 2, expected_presentation_revision: 3, picture,
  });
  expect(projectPictureBody("one", { ...write, picture: null })).not.toHaveProperty("icon");
  expect(projectPictureBody("one", { ...write, picture: null, icon: null })).toMatchObject({ icon: null });
  expect(() => projectPictureBody("one", { ...write, picture, icon: null })).toThrow();
  expect(() => projectPictureBody("one", { ...write, picture: { ...picture, dark: { ...image, data: Buffer.alloc(65537).toString("base64") } } })).toThrow();
  expect(() => projectPictureBody("one", { ...write, picture: { ...picture, image: { content_type: "image/svg+xml", data: "AA==" } } } as never)).toThrow();
  expect(validProjectPicture({ version, mode: "mask", dark_version: "not-a-hash" })).toBe(false);
});

it("reads only the expected raster types and sends optimistic project writes over management", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response("abc", { headers: { "Content-Type": "image/png" } }))
    .mockResolvedValueOnce(new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }))
    .mockResolvedValueOnce(Response.json({ project_id: "one", presentation_revision: 4, icon_picture: { version, mode: "original" } }))
    .mockResolvedValueOnce(Response.json({ project_id: "other", presentation_revision: 4, icon_picture: null }));
  const client = new CutexClient({ baseUrl: "http://test.invalid", token: "fixture" }, { fetch, clientId: "test" });
  expect(await client.projectIconPicture("one", "../invalid")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(await client.projectIconPicture("one/two", version)).toMatchObject({ data: "YWJj" });
  const url = new URL(String(fetch.mock.calls[0]?.[0]));
  expect(url.pathname).toBe("/v2/agent-management/project-icon-picture");
  expect(Object.fromEntries(url.searchParams)).toEqual({ project_id: "one/two", version });
  expect(await client.projectIconPicture("one", version)).toBeNull();
  await client.putProjectIconPicture("one", { ...write, picture });
  expect(fetch.mock.calls[2]?.[1]?.method).toBe("POST");
  await expect(client.putProjectIconPicture("one", { ...write, picture: null })).rejects.toThrow();
});
