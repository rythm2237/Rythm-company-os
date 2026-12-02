import assert from "node:assert/strict";
import { createMetaContentReader } from "../lib/social-discovery/meta-content";

async function main() {
  const requests: string[] = [];
  const reader = createMetaContentReader({
    resource: { kind: "instagram", login: "instagram", id: "100" },
    version: "v27.0",
    accessToken: "fixture-token",
    maxRequests: 4,
    request: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, "graph.instagram.com");
      assert.equal(url.searchParams.has("access_token"), false);
      assert.equal(init?.method, "GET");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
      requests.push(url.pathname);

      if (url.pathname.endsWith("/media") && !url.searchParams.has("after")) {
        return Response.json({
          data: [
            { id: "1", media_type: "IMAGE", caption: "Photo" },
            { id: "2", media_type: "VIDEO", caption: "Video" },
            { id: "3", media_type: "CAROUSEL_ALBUM", caption: "Unknown children" },
          ],
          paging: { next: "https://example.invalid/?access_token=private", cursors: { after: "page-2" } },
        });
      }
      if (url.pathname.endsWith("/media")) {
        assert.equal(url.searchParams.get("after"), "page-2");
        return Response.json({ data: [] });
      }
      if (url.pathname.endsWith("/comments")) {
        return Response.json({ data: [{ id: "4", text: "Comment" }] });
      }
      return Response.json({ id: "100", name: "Fixture" });
    },
  });

  await assert.rejects(reader.readComments("9"), /outside/);
  assert.equal((await reader.readProfile()).name, "Fixture");
  const page = await reader.readPosts();
  assert.deepEqual(page.posts.map((post) => post.id), ["1"]);
  await assert.rejects(reader.readComments("2"), /outside/);
  await assert.rejects(reader.readComments("3"), /outside/);
  assert.equal((await reader.readComments("1")).comments[0]?.text, "Comment");
  assert.deepEqual(await reader.readPosts(page.next ?? undefined), { posts: [], next: null });
  await assert.rejects(reader.readPosts(), /limit reached/);
  assert.equal(requests.length, 4);

  const facebook = createMetaContentReader({
    resource: { kind: "facebook_page", login: "facebook", id: "200" },
    version: "v27.0",
    accessToken: "fixture-token",
    maxRequests: 1,
    request: async (input) => {
      assert.equal(new URL(String(input)).hostname, "graph.facebook.com");
      return Response.json({
        data: [
          { id: "200_1", message: "Text only" },
          { id: "200_2", attachments: { data: [{ media_type: "video" }] } },
          { id: "200_3", attachments: { data: [{ media_type: "photo" }], paging: { next: "opaque" } } },
        ],
      });
    },
  });
  assert.deepEqual((await facebook.readPosts()).posts.map((post) => post.id), ["200_1"]);
  console.log("SIMULATED Meta Graph transport checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
