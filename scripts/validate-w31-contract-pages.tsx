import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ConsumerRights from "../app/(public)/consumer-rights/page";
import DataRequests from "../app/(public)/data-requests/page";
import Dpa from "../app/(public)/dpa/page";
import Privacy from "../app/(public)/privacy/page";
import Subprocessors from "../app/(public)/subprocessors/page";
import Terms from "../app/(public)/terms/page";
import { ONLINE_CHECKOUT_ENABLED } from "../lib/commercial/activation-policy";

Object.assign(globalThis, { React });

const terms = renderToStaticMarkup(<Terms />);
assert.match(terms, /invoice is issued outside the application/);
assert.match(terms, /href="\/contact\?topic=activation"[^>]*>contact Billing/);
assert.match(terms, /current paid period runs to the recorded end date/);
assert.match(terms, /service levels, measurement rules and remedies must be set out in the signed order/);

const dpa = renderToStaticMarkup(<Dpa />);
assert.match(dpa, /href="\/data-requests"/);
assert.match(dpa, /opportunity to object/);
assert.match(dpa, /backup expiry and recovery reconciliation are assessed separately/);

const requests = renderToStaticMarkup(<DataRequests />);
assert.match(requests, /Submitting a request starts a review/);
assert.match(requests, /href="mailto:privacy@rythm-os\.com/);

const privacy = renderToStaticMarkup(<Privacy />);
assert.match(privacy, /Invoices and transfers of funds are handled outside the application/);
assert.match(privacy, /href="\/data-requests"/);

const providers = renderToStaticMarkup(<Subprocessors />);
assert.match(providers, /intended additions or replacements and an opportunity to object/);
assert.match(providers, /runtime can involve processing outside the EEA/);

const consumer = renderToStaticMarkup(<ConsumerRights />);
assert.match(consumer, /href="\/withdrawal"/);
assert.match(consumer, /href="\/terms"/);
assert.equal(ONLINE_CHECKOUT_ENABLED, false);

console.log("PASS six W31 public pages: assisted billing, cancellation, data-request review, subprocessor disclosure and consumer withdrawal.");
