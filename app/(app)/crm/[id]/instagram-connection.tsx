import { Suspense } from "react";
import { getCustomerInstagram } from "@/lib/social-discovery/customer-instagram-oauth";
import { openCustomerMetaReader } from "@/lib/social-discovery/customer-meta-content";
import { SubmitButton } from "@/components/ui/Button";
import styles from "./instagram-connection.module.css";

const formatCount = new Intl.NumberFormat("en");
const formatDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const mediaLabels: Record<string, string> = { IMAGE: "Photo", VIDEO: "Video", CAROUSEL_ALBUM: "Carousel" };

function safeLink(value: string | null | undefined, instagramOnly = false) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (instagramOnly && !["www.instagram.com", "instagram.com"].includes(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function count(value: number | null | undefined) {
  return value == null ? "—" : formatCount.format(value);
}

function intentFields(customerId: string, intent: "connect" | "disconnect") {
  return <>
    <input type="hidden" name="customerId" value={customerId} />
    <input type="hidden" name="intent" value={intent} />
  </>;
}

async function Overview({ customerId, resourceId }: { customerId: string; resourceId: string }) {
  const overview = await (async () => {
    try {
      const reader = await openCustomerMetaReader({ customerId, resourceKind: "instagram", resourceId });
      return await reader.readInstagramOverview();
    } catch {
      return null;
    }
  })();
  if (!overview?.profile && !overview?.posts) {
    return <p className={styles.notice} role="status">Instagram is connected, but the latest data couldn't be loaded. Reload this page to try again.</p>;
  }
  const { profile, posts } = overview;
  const website = safeLink(profile?.website);
  const groups = [
    { label: "Photos", type: "IMAGE", tone: "photo" },
    { label: "Carousels", type: "CAROUSEL_ALBUM", tone: "carousel" },
    { label: "Videos", type: "VIDEO", tone: "video" },
  ].map(item => ({ ...item, value: (posts ?? []).filter(post => post.kind === item.type).length }));
  const otherCount = (posts?.length ?? 0) - groups.reduce((sum, item) => sum + item.value, 0);
  if (otherCount > 0) groups.push({ label: "Other", type: "OTHER", tone: "other", value: otherCount });

  return <div className={styles.dashboard}>
    {profile ? <>
      {profile.biography || website ? <div className={styles.bio}>
        {profile.biography && <p>{profile.biography}</p>}
        {website && <a href={website} target="_blank" rel="noopener noreferrer">Profile website ↗</a>}
      </div> : null}
      <dl className={styles.metrics}>
        <div><dt>Followers</dt><dd>{count(profile.followers)}</dd></div>
        <div><dt>Following</dt><dd>{count(profile.following)}</dd></div>
        <div><dt>Total posts</dt><dd>{count(profile.totalPosts)}</dd></div>
      </dl>
    </> : <p className={styles.notice}>Instagram didn't return profile details for this request.</p>}
    {posts === null ? <p className={styles.notice}>Recent posts could not be loaded. Reload to try again.</p>
    : posts.length ? <div className={styles.columns}>
      <section className={styles.block} aria-label="Recent content mix">
        <h4>Content mix</h4>
        <p>Based on {posts.length} recent {posts.length === 1 ? "post" : "posts"} returned by Instagram.</p>
        <div className={styles.chart} aria-hidden="true">
          {groups.filter(group => group.value > 0).map(group => (
            <span key={group.type} data-tone={group.tone} style={{ flexGrow: group.value }} />
          ))}
        </div>
        <ul className={styles.legend}>
          {groups.map(group => <li key={group.type}><span><i data-tone={group.tone} />{group.label}</span><strong>{group.value}</strong></li>)}
        </ul>
      </section>
      <section className={styles.block} aria-label="Latest Instagram posts">
        <h4>Latest posts</h4>
        <p>Likes and comments are shown when Instagram returns their counts.</p>
        <ul className={styles.posts}>
          {posts.slice(0, 5).map(post => {
            const link = safeLink(post.permalink, true);
            const label = mediaLabels[post.kind ?? ""] ?? "Post";
            const title = post.caption || label;
            return <li key={post.id}>
              <div><small>{label}{post.publishedAt !== null ? ` · ${formatDate.format(post.publishedAt)}` : ""}</small>
                {link ? <a href={link} target="_blank" rel="noopener noreferrer">{title}</a> : <span>{title}</span>}
              </div>
              <small>{count(post.likes)} likes · {count(post.comments)} comments</small>
            </li>;
          })}
        </ul>
      </section>
    </div> : <p className={styles.notice}>Instagram returned no recent posts for this account.</p>}
    <p className={styles.help}>Source: Instagram. A dash means the metric was not returned.</p>
  </div>;
}

export async function InstagramConnection({ customerId, result }: { customerId: string; result?: string }) {
  const connection = await getCustomerInstagram(customerId);
  if (!connection) return null;
  const connected = connection.status === "connected";
  const expired = connection.status === "expired";
  const linked = connected || expired;
  const username = linked ? connection.username : null;

  return (
    <section id="customer-instagram" className={styles.card} aria-labelledby="customer-instagram-heading">
      <header className={styles.header}>
        <span className={styles.mark} aria-hidden="true">IG</span>
        <div className={styles.identity}>
          <h3 id="customer-instagram-heading">Instagram overview</h3>
          {username && <a href={`https://www.instagram.com/${encodeURIComponent(username)}/`} target="_blank" rel="noopener noreferrer">@{username} ↗</a>}
        </div>
        <span className={styles.status} data-state={connection.status}>
          {connected ? "Connected" : expired ? "Reconnect needed" : connection.status === "unavailable" ? "Unavailable" : "Not connected"}
        </span>
      </header>

      {result === "cancelled" && <p className={styles.notice} role="status">Authorization was cancelled. You can try again.</p>}
      {result === "failed" && <p className={styles.notice} role="alert">Instagram couldn't complete the request. Verify the selected account in Meta and try again.</p>}
      {result === "disconnected" && connection.status === "unconnected" &&
        <p className={styles.notice} role="status">Instagram was disconnected from this customer.</p>}

      {connected ? <Suspense fallback={<p className={styles.notice} role="status">Loading the latest Instagram data…</p>}>
        <Overview customerId={customerId} resourceId={connection.resourceId} />
      </Suspense> : connection.status !== "unavailable" ? <div className={styles.setup}>
        <div><h4>{expired ? "Restore profile access" : "See this customer's Instagram activity"}</h4>
          <p>Choose the account in Meta. You'll return to this customer with access to the profile and posts.</p>
        </div>
        <form action="/api/instagram" method="post">
          {intentFields(customerId, "connect")}
          <SubmitButton>{expired ? "Reconnect Instagram" : "Connect Instagram"}</SubmitButton>
        </form>
      </div> : <p className={styles.notice} role="alert">Instagram setup is temporarily unavailable.</p>}

      {linked && <details className={styles.manage}>
        <summary>Manage connection</summary>
        <p>Disconnect from this customer and remove the saved access from RYTHM.</p>
        <form action="/api/instagram" method="post">
          {intentFields(customerId, "disconnect")}
          <SubmitButton className="secondary-button">Disconnect from RYTHM</SubmitButton>
        </form>
      </details>}
    </section>
  );
}
