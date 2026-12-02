import { getCustomerInstagram } from "@/lib/social-discovery/customer-instagram-oauth";
import { SubmitButton } from "@/components/ui/Button";

export async function InstagramConnection({ customerId, result }: { customerId: string; result?: string }) {
  const connection = await getCustomerInstagram(customerId);
  if (!connection) return null;

  const connected = connection.status === "connected";
  const expired = connection.status === "expired";
  return (
    <section id="customer-instagram" aria-labelledby="customer-instagram-heading">
      <h3 id="customer-instagram-heading" className="crm-subheading">Instagram</h3>
      {connected && <p role="status">@{connection.username} is connected to this customer for the preview.</p>}
      {expired && <p>Access expired. Reconnect @{connection.username} to restore profile access.</p>}
      {connection.status === "unconnected" &&
        <p>Choose the customer's test account in Meta. You'll return to this customer record.</p>}
      {connection.status === "unavailable" && <p role="alert">Instagram setup is temporarily unavailable.</p>}
      {result === "cancelled" && <p role="status">Instagram authorization was cancelled. You can try again.</p>}
      {result === "failed" && (
        <p role="alert">The Instagram request could not be completed. Check that you selected the test account and that it is not connected to another customer.</p>
      )}
      {result === "disconnected" && connection.status === "unconnected" &&
        <p role="status">Instagram was disconnected from this customer.</p>}
      {connection.status !== "unavailable" && (
        <form action="/api/instagram" method="post">
          <input type="hidden" name="customerId" value={customerId} />
          <input type="hidden" name="intent" value="connect" />
          {!connected && <SubmitButton>{expired ? "Reconnect Instagram" : "Connect Instagram"}</SubmitButton>}
        </form>
      )}
      {(connected || expired) && (
        <form action="/api/instagram" method="post">
          <input type="hidden" name="customerId" value={customerId} />
          <input type="hidden" name="intent" value="disconnect" />
          <SubmitButton className="secondary-button">Disconnect from RYTHM</SubmitButton>
        </form>
      )}
    </section>
  );
}
