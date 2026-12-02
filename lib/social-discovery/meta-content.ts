/**
 * Server-side Meta Graph transport for already-authorized resources.
 * Tokens are supplied by the credential boundary, never by website visitors.
 */
export type MetaResource =
  | { kind: "instagram"; login: "instagram" | "facebook"; id: string }
  | { kind: "facebook_page"; login: "facebook"; id: string };

type GraphObject = Record<string, unknown>;

function object(value: unknown): GraphObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid Meta Graph response.");
  }
  return value as GraphObject;
}

function identifier(value: unknown, facebookPost = false): string {
  const pattern = facebookPost ? /^\d{1,32}(?:_\d{1,32})?$/ : /^\d{1,32}$/;
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error("Invalid Meta Graph identifier.");
  }
  return value;
}

function string(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function createMetaContentReader({
  resource, accessToken, version, maxRequests, request = fetch,
}: {
  resource: MetaResource;
  accessToken: string;
  version: string;
  maxRequests: number;
  request?: typeof fetch;
}) {
  if (!/^v\d{1,3}\.\d{1,2}$/.test(version) || !accessToken.trim()) {
    throw new Error("Meta Graph version or credential is missing or invalid.");
  }
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1 || maxRequests > 100) {
    throw new Error("Invalid Meta Graph request limit.");
  }
  let remainingRequests = maxRequests;
  const resourceId = identifier(resource.id);
  const instagram = resource.kind === "instagram";
  const host = resource.login === "instagram" ? "graph.instagram.com" : "graph.facebook.com";

  async function read(path: string, fields: string, after?: string) {
    const url = new URL(`https://${host}/${version}/${path}`);
    url.searchParams.set("fields", fields);
    if (path.includes("/")) url.searchParams.set("limit", "25");
    if (after) {
      if (after.length > 4096) throw new Error("Invalid Meta Graph cursor.");
      url.searchParams.set("after", after);
    }

    if (remainingRequests === 0) throw new Error("Meta Graph request limit reached.");
    remainingRequests--;
    const response = await request(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => { throw new Error("Meta Graph request failed."); });
    if (!response.ok) throw new Error(`Meta Graph request returned HTTP ${response.status}.`);
    const result = object(await response.json().catch(() => null));
    if (result.error) throw new Error("Meta Graph returned an error.");
    return result;
  }

  async function page(path: string, fields: string, after?: string) {
    const result = await read(path, fields, after);
    if (!Array.isArray(result.data)) throw new Error("Invalid Meta Graph page.");
    const paging = result.paging ? object(result.paging) : {};
    const cursors = paging.cursors ? object(paging.cursors) : {};
    // Retain the opaque cursor only. Paging URLs can contain credentials.
    const next = typeof paging.next === "string" ? string(cursors.after) : null;
    return { entries: result.data.map(object), next: next !== after ? next : null };
  }

  // A comments edge is reachable only after the item was read from this resource.
  const eligiblePosts = new Set<string>();

  return {
    async readInstagramOverview() {
      if (!instagram) throw new Error("Instagram resource required.");

      const profileFields = "id,username,name,biography,website";
      const postFields = "id,media_type,caption,permalink,timestamp";
      // Optional metrics can be unavailable for an otherwise valid grant.
      const [profile, media] = await Promise.allSettled([
        read(resourceId, profileFields + ",followers_count,follows_count,media_count")
          .catch(() => read(resourceId, profileFields)),
        page(`${resourceId}/media`, postFields + ",like_count,comments_count")
          .catch(() => page(`${resourceId}/media`, postFields)),
      ]);
      const count = (value: unknown) =>
        typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
      const data = profile.status === "fulfilled" && profile.value.id === resourceId ? profile.value : null;
      const posts = media.status === "fulfilled" ? media.value.entries.flatMap(entry => {
        if (typeof entry.id !== "string" || !/^\d{1,32}$/.test(entry.id)) return [];
        const date = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
        return [{
          id: entry.id,
          kind: string(entry.media_type),
          caption: string(entry.caption)?.slice(0, 180) ?? null,
          permalink: string(entry.permalink),
          publishedAt: Number.isFinite(date) ? date : null,
          likes: count(entry.like_count),
          comments: count(entry.comments_count),
        }];
      }).sort((a,b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)) : null;
      return {
        profile: data ? {
          name: string(data.name),
          biography: string(data.biography),
          website: string(data.website),
          followers: count(data.followers_count),
          following: count(data.follows_count),
          totalPosts: count(data.media_count),
        } : null,
        posts,
      };
    },

    async readProfile() {
      const fields = instagram ? "id,username,name,biography,website" : "id,name,about,website";
      const result = await read(resourceId, fields);
      if (identifier(result.id) !== resourceId) throw new Error("Unexpected Meta Graph resource.");
      return {
        id: resourceId,
        name: string(result.name),
        username: string(result.username),
        description: string(instagram ? result.biography : result.about),
        website: string(result.website),
      };
    },

    async readPosts(after?: string) {
      const result = instagram
        ? await page(`${resourceId}/media`, "id,media_type,caption,permalink,timestamp", after)
        : await page(`${resourceId}/posts`, "id,message,permalink_url,created_time,attachments{media_type}", after);
      const posts = result.entries.flatMap((entry) => {
        // Instagram albums may contain video. Facebook attachment types are
        // conservatively allow-listed and returned without media URLs.
        const attachments = entry.attachments ? object(entry.attachments) : { data: [] };
        const facebookAttachments = attachments.data;
        const eligible = instagram
          ? entry.media_type === "IMAGE"
          : !attachments.paging && Array.isArray(facebookAttachments) && facebookAttachments.every(
            (attachment) => ["photo", "link"].includes(String(object(attachment).media_type)),
          );
        if (!eligible) return [];
        const id = identifier(entry.id, !instagram);
        eligiblePosts.add(id);
        return [{
          id,
          text: string(instagram ? entry.caption : entry.message),
          permalink: string(instagram ? entry.permalink : entry.permalink_url),
          publishedAt: string(instagram ? entry.timestamp : entry.created_time),
        }];
      });
      return { posts, next: result.next };
    },

    async readComments(postId: string, after?: string) {
      if (!eligiblePosts.has(postId)) throw new Error("Post is outside this reader's eligible resource.");
      const result = await page(
        `${identifier(postId, !instagram)}/comments`,
        instagram ? "id,text,timestamp" : "id,message,created_time",
        after,
      );
      return {
        comments: result.entries.map((entry) => ({
          id: identifier(entry.id, !instagram),
          text: string(instagram ? entry.text : entry.message),
          publishedAt: string(instagram ? entry.timestamp : entry.created_time),
        })),
        next: result.next,
      };
    },
  };
}
