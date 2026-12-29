# @canopy-io/node

```bash
npm install @canopy-io/node
```

## The client

Server-to-server calls use an API key (`cnpy_…`), never shipped to a browser. A bearer `accessToken` in its place must be a Console user's token; an identity's token is accepted only on the organization routes (`/api/v1/organizations/*`, `/api/v1/access-previews/*`), and anything else answers `403 auth.wrong_principal_type`. Responses come back unwrapped, lists page with `for await`, and errors carry a stable `code`.

```ts
import { Canopy, isCanopyError } from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });

export async function grant(
  identityId: string,
  nodeId: string,
  roleId: string,
) {
  try {
    await canopy.assignments.create({
      identity_id: identityId,
      node_id: nodeId,
      role_id: roleId,
    });
  } catch (error) {
    // Branch on the code, never on the message.
    if (isCanopyError(error) && error.code === "rbac.assignment_conflict") {
      return;
    }

    throw error;
  }
}

export async function listEmails(): Promise<string[]> {
  const emails: string[] = [];

  for await (const identity of canopy.identities.list({ take: 50 })) {
    emails.push(identity.email);
  }

  return emails;
}
```

Every error Canopy sends has a `code`, framework refusals included (`request.validation_failed`, `request.not_found`). It is null only when something else answered, such as a proxy. `error.correlationId` is the id Canopy logged the request under: log it, and quote it to Canopy's support.

Anything without a typed wrapper goes through `canopy.client.request`, with the same envelope handling, errors and retries:

```ts
import { Canopy } from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });

export const recentEvents = () =>
  canopy.client.request("GET", "/api/v1/audit-events", {
    query: { limit: 50 },
  });
```

The client retries only what is safe to replay (idempotent methods on `5xx`, and any `429`). Do not wrap it in your own retry loop.

A resource method refuses an id that is missing, empty, `.` or `..` with a `TypeError` and sends nothing, so check ids from a request before passing them. `client.request` refuses a path that would leave Canopy's address or has an empty, `.` or `..` segment. No request follows a redirect: one from Canopy's address rejects with `CanopyConnectionError` (`redirected: true`, `500` from `authorizationErrorStatus`), and one from the signing keys' address fails verification with `token.jwks_redirected` (`500` from `tokenErrorStatus`). Set `baseUrl`, `issuer` or `jwksUri` to the final address.

Every public `POST` whose repeat would create, rotate or send something a second time honours `Idempotency-Key`: creates (API keys, webhooks, OAuth clients, nodes, organizations, invitations, SCIM tokens), every secret and key rotation, password reset emails, exports and imports. Its generated types and its API reference page show the header. With the same key a repeat gets the first answer and does nothing twice, so a dropped connection never mints a second secret or rotates twice. `canopy.organizations.create`, `createInvite`, `mintDirectoryToken` and `rotateDirectoryToken`, and `canopy.agents.addCredential` and `assignRole`, take `{ idempotencyKey }` as their last argument. Through `canopy.client.request`, spread `withIdempotency({ idempotencyKey })`. Either way, send a key you keep for that one operation, and the client also retries the call on a `5xx`, a dropped connection and `409 idempotency.request_in_progress`; without a key it is sent once:

```ts
import { randomUUID } from "node:crypto";

import { Canopy, withIdempotency } from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });

export const createReportingKey = () =>
  canopy.client.request("POST", "/api/v1/api-keys", {
    body: { name: "Reporting", access_mode: "scoped", scopes: ["audit.view"] },
    ...withIdempotency({ idempotencyKey: randomUUID() }),
  });
```

- `409 idempotency.outcome_unknown`: an earlier attempt started and its result was not recorded, so it is not run again. Check whether it took effect, then use a new key.
- `422 idempotency.key_reused_with_different_request`: the key was used for a different request (another body, `If-Match` or Environment). Use one key per operation.
- Never send the key, or declare `idempotent`, on a `POST` that does not declare the header, such as `POST /api/v1/assignments/bulk-create`: it was left without one because a repeat is already harmless or refused, and the client must not retry it blind.
- A key that rotates itself cannot retry: its old secret stops working at once. Rotate a key with another credential.

Lists are paged: `{ items, pagination }`, 20 per page by default and at most 100 (`take`). Every list wrapper returns a `Paginator` (`for await`, `.all()`, `.first()`), including `identities.sessions` and `organizations.listDirectoryGroups`. A list read through `canopy.client.request`, such as `GET /api/v1/nodes`, answers one page; walk it with `paginate` rather than reading the first page as the whole. `permissions.evaluateBulk` takes 1 to 100 checks and refuses more with a `400`.

## Provisioning with an account key

A script that sets up Applications and Environments, single sign-on or administrators uses an **account key**, created under **Tenant → Account API Keys**: it belongs to the Account, is always scoped, and never has full access. A running backend uses an **Environment key** instead ([choosing.md](choosing.md)).

An account key names the Environment it acts in, per request, with `X-Canopy-Environment`. Pass `environmentId` to the client to send it on every request, or on a single call to work across Environments (`null` sends none). The Account's own routes (`/api/v1/applications`, `/api/v1/environments/:id`, `/api/v1/sso`, `/api/v1/admin-roles`, `/api/v1/admin-assignments`, `/api/v1/administrators`, `/api/v1/billing`, `/api/v1/account`, `/api/v1/account-webhooks`) ignore it.

```ts
import { Canopy, type ResponseBody, withConcurrency } from "@canopy-io/node";

// An account key, held by the provisioning script or CI job alone.
const canopy = new Canopy({ apiKey: process.env.CANOPY_ACCOUNT_KEY });

export async function provisionStaging(applicationId: string) {
  // The Account's own route: no Environment named.
  const created = await canopy.client.request<
    ResponseBody<"ApiApplicationsController_createEnvironment">
  >("POST", `/api/v1/applications/${applicationId}/environments`, {
    body: { name: "Staging", slug: "staging" },
  });
  const environmentId = created.environment.id;

  // The Environment's routes: name it on each call.
  const settings = await canopy.client.request<
    ResponseBody<"ApiAuthSettingsController_get">
  >("GET", "/api/v1/auth-settings", { environmentId });

  await canopy.client.request("PATCH", "/api/v1/auth-settings", {
    environmentId,
    body: { allow_self_signup: false },
    // A save over someone else's newer change answers 409 instead of
    // overwriting it.
    ...withConcurrency({ ifMatch: `"${settings.version}"` }),
  });

  // The signing secret is in this response only: store it now.
  return canopy.client.request<ResponseBody<"ApiWebhooksController_create">>(
    "POST",
    "/api/v1/webhooks",
    {
      environmentId,
      body: {
        url: "https://hooks.example.com/canopy",
        event_types: ["role.created"],
      },
    },
  );
}
```

- Give the key only the scopes the script uses. The Account's own routes take account scopes (`application.manage`, `sso.manage`, `admin_governance.manage`, `billing.view` and the like), which only an account key can hold.
- A key hands out nothing it does not hold: an administrator role or grant beyond its scopes answers `403 admin_role.capability_beyond_key`, and `admin_governance.manage` and `api_keys.manage` are beyond every key.
- An Environment-level route called with an account key and no Environment answers `400 api_key.environment_required`; an Environment key on an Account route answers `403`.
- Turning on `mfa.mfa_required`, `passkey_login_enabled`, `organizations_create_on_signup` or `organizations_membership_required`, creating an organization, or enabling a third social provider in one Environment needs the Starter plan or above. On Free it answers `403 plan_feature_unavailable` (the provider, `409 plan_limit_exceeded`), with the plan that lifts it in `data.required_plan`. Stop the script and tell the user; do not retry it or reach the setting another way.
- An `If-Match` that is not a whole number answers `400 if_match.invalid`; leave the header out to skip the check.
- `canopy.identities.update(id, input, { ifMatch })` takes the identity's `version` the same way, and so do `canopy.roles.setPermissions` (the role's) and `canopy.organizations.mapDirectoryGroup` and `unmapDirectoryGroup` (the directory group's). A route the client does not wrap takes it through `withConcurrency`, as above: API keys, publishable keys, branding, the access model (the `version` `GET /api/v1/access-model` returns), an Environment import, SSO activation and disabling, and SCIM group mappings.
- A person's answers to the Environment's sign-up fields are the identity's `profile`, by field key, kept apart from `metadata`. `GET /api/v1/identities/:id/detail` (`ResponseBody<"ApiIdentitiesController_getIdentityDetail">`) returns them with the identity's `version`, every field included, one the person does not see too. `canopy.identities.create` takes `profile`, and `canopy.identities.update(id, { profile: { company_size: "large", seats: null } }, { ifMatch })` changes only the answers it names, `null` taking an optional one away. Each answer is checked as the sign-up form checks it; a wrong one answers `400 identity.profile_invalid`. A required field left unanswered is asked of the person at their next sign-in. Replacing `metadata` never changes an answer, and an answer never belongs in `metadata`.

## Branding the hosted pages

`/api/v1/branding` sets how an Environment's hosted pages and emails look. The fonts, layout, dark look, text and card colors, corners, reworded texts, the header, notice and footer and custom CSS need a plan with hosted page customization (Starter and up): setting one on Free answers `403 plan_feature_unavailable`, and `customization_available` on `GET /api/v1/branding` says whether the Account has it. Read the lists before writing, and preview before saving:

```ts
import { Canopy, type ResponseBody, withConcurrency } from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });

export async function rebrandSignIn() {
  // A font is an id from this list, or the https URL of a WOFF2 file.
  const { items: fonts } = await canopy.client.request<
    ResponseBody<"ApiBrandingController_getFonts">
  >("GET", "/api/v1/branding/fonts");

  // Only the texts this list names can be reworded. Each keeps its
  // placeholders and stays within its max_length.
  const { items: texts } = await canopy.client.request<
    ResponseBody<"ApiBrandingController_getTextKeys">
  >("GET", "/api/v1/branding/text-keys");
  const heading = texts.find(
    (text) => text.key === "authHosted.login.signInHeading",
  );

  if (!heading) {
    throw new Error("The sign-in heading cannot be reworded.");
  }

  const changes = {
    primary_color: "#0b5cff",
    heading_font: fonts.find((font) => font.kind === "serif")?.id ?? null,
    text_overrides: {
      [heading.locale]: { [heading.key]: "Welcome back to Acme" },
    },
  };

  // Renders the page in the state that shows this text, with the changes
  // laid over the saved branding. Nothing is saved.
  const preview = await canopy.client.request<
    ResponseBody<"ApiBrandingController_preview">
  >("POST", "/api/v1/branding/preview", {
    body: {
      page: heading.page,
      state: heading.preview_state,
      branding: changes,
    },
  });

  if (!preview.html.includes("Welcome back to Acme")) {
    throw new Error("The preview does not show the new heading.");
  }

  const current = await canopy.client.request<
    ResponseBody<"ApiBrandingController_getBranding">
  >("GET", "/api/v1/branding");

  return canopy.client.request("PATCH", "/api/v1/branding", {
    body: changes,
    ...withConcurrency({ ifMatch: `"${current.version}"` }),
  });
}
```

- Send only the fields that change; `null` clears one. A text set to `null` in `text_overrides` returns to its default.
- `header_html`, `notice_html` and `footer_html` keep links, paragraphs, bold, italics, line breaks, lists and https images; everything else is removed when saved, so read the response for what was kept.
- `custom_css` is the customer's own CSS for the hosted pages (not emails), applied after every other setting, up to 20,000 characters. It sets the published `--hp-*` tokens (`:root { --hp-field-height: 52px; }`) and styles the published `hp-*` classes; `[data-page="register"]` on `<body>` names one page and `[data-provider="google"]` one social button. Write the dark look as `@media (prefers-color-scheme: dark)`: it follows `color_scheme`. A save and a preview answer `400` with the line of each problem for `@import`, `@font-face`, `url()` and any other function that loads a file (set images and fonts with the branding fields), a selector on a field's `value`, a `--_hp-*` name, `</`, and CSS that does not parse. The tokens, classes and page names are listed at https://canopy-io.com/docs/authentication/branding#custom-css; a class that is not listed there may change.
- `GET /api/v1/branding/preview-pages` lists every page and email the preview renders, with their states.
- `signup_fields` is the Environment's list of sign-up fields, in order: the built-in `email` and `password`, `first_name` and `last_name` where it asks them (`{ "key": "first_name", "required": true }`), and up to 20 of its own, each with `key`, `type` (`short_text`, `long_text`, `number`, `dropdown`, `checkbox`), `label` and its settings (`required`, `help_text`, `person_can_see`, `person_can_edit`, `choices`, `max_length`, `min`, `max`, `pattern`, `pattern_message`). Send the whole list; a field left out is removed with its answers, and `null` returns to email and password alone. A saved field's `key` and `type` never change. Fields of your own need hosted page customization; the names do not.
- A web OAuth client can carry its own look over the Environment's: `branding` on `PATCH /api/v1/oauth-clients/:id` takes the same fields except those that belong to the Environment: `signup_fields` and a sign-up field's wording (`400 oauth.client_signup_fields_invalid`), and `page_template` and `page_template_sources` (`400 oauth.client_page_template_invalid`). `null` gives one back to the Environment. A sign-in that client starts wears it, on every hosted page and in the emails it sends. A machine client takes none (`400 oauth.machine_client_branding_invalid`).

## Verifying an access token

One fetch of the signing keys, then every verification is local. Name the Environment, and the audience your tokens carry: a Hosted Login token's `aud` is your OAuth `client_id`, a Direct API token's is the Environment's id. The verifier refuses a token whose `aud` it was not told to check; list both to accept both. An outside app's tokens (an app another company makes, signing your people in through the Environment) are signed with the same Environment keys and carry `app_kind: "third_party"`: the verifier refuses every one with `token.third_party_app_not_allowed` (a `401`), even when that app's `client_id` is in `audience`. A token naming another audience is refused with `token.audience_mismatch`, and with no `audience` configured, any token that names one is refused with `token.audience_unverified`. Name only your own client's `client_id` or the Environment's id. `allowThirdPartyAppTokens: true` is for the outside app's own code, verifying the tokens issued to it, never for your API.

```ts
import {
  TokenVerifier,
  tokenErrorStatus,
  type CanopyTokenClaims,
} from "@canopy-io/node";

// One verifier per process: it caches the key set. It accepts identity tokens
// only (your end users); admin, staff and API-key tokens are refused.
const verifier = new TokenVerifier({
  environmentId: process.env.CANOPY_ENVIRONMENT_ID ?? "",
  // Hosted Login tokens name your OAuth client id; Direct API tokens name
  // the Environment's id. To accept both, list both.
  audience:
    process.env.CANOPY_OAUTH_CLIENT_ID ?? process.env.CANOPY_ENVIRONMENT_ID,
});

export async function authenticate(
  authorization: string | undefined,
): Promise<CanopyTokenClaims | null> {
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : undefined;

  if (!token) {
    return null;
  }

  try {
    return await verifier.verify(token);
  } catch (error) {
    // The token's own faults (expired, bad signature, wrong issuer) are a 401:
    // no claims. Anything else is rethrown for the caller to answer with
    // tokenErrorStatus(error).status, 503 when the keys could not be read.
    // error.code is for your logs.
    if (tokenErrorStatus(error).status === 401) {
      return null;
    }

    throw error;
  }
}
```

- **Answer what `authenticate` throws.** Catch it where you answer the request and send `tokenErrorStatus(error).status`. An uncaught throw becomes a `500` in Express, Next.js route handlers and most frameworks, which reports a Canopy outage as a broken integration.

- On a custom auth domain or self-hosted instance, pass `issuer` (for example `https://auth.acme.com`) instead of `environmentId`.
- When the backend reaches Canopy at a different address than the one its tokens name (a container calling `http://canopy.localhost:8080` while `iss` reads `https://auth.example.com/environments/<id>`), an issuer derived from `CANOPY_BASE_URL` matches no token. Pass both: `issuer` exactly as `iss` reads, and `jwksUri` (`<reachable origin>/environments/<id>/.well-known/jwks.json`) for where to fetch the signing keys. Canopy serves them only on its own hosts (the address its tokens name, a loopback address or a `*.localhost` name); any other hostname, such as a Docker service name, answers `404 auth.domain_host_not_served`. `CANOPY_BASE_URL` stays the address the client calls.
- Pre-auth tokens (issued before an administrator picks an Account) are refused by default. Leave it that way.
- `claims.amr` says how the session was proven (`pwd`, `otp`, `sso`, `fed` with the provider for a social sign-in such as `["fed", "google"]`, `hwk` for a passkey sign-in, which carries `mfa` with it as `["hwk", "mfa"]`, plus `mfa` after a second factor). A remembered device that stood in for the second factor adds `remembered_device` beside `mfa`. Require `claims.amr?.includes("mfa")` before a sensitive action if the product needs it, and refuse `remembered_device` too when the factor must have been cleared in this sign-in. That depends on the plan: only Starter and above can turn on a second-factor requirement or passkey sign-in, so on a Free Account that never had either no token carries `mfa`, and a check that demands it refuses everyone.
- A token carrying `permissions` and an `org_id` carries `org_permissions` too: the keys held at that organization (`org_permissions_overflow` when cut short). It answers a check at the organization itself only; a node beneath it can carry its own grants and denies, so check there with `LocalAuthorizer`. `claims.sid` names the session, the same across refreshes.
- **Custom claims.** An Environment can map facts of its own onto the token (Console: Tenant → Tokens & Keys → Custom claims, or `PUT /api/v1/token-claims`): a `plan` copied from the identity's or organization's metadata, say. Name them to `verify` to read them typed; each is optional, because a value that is not stored is left off the token, and so is one that did not fit the token's size limit, which `claims.custom_claims_overflow` reports. A claim can also read a person's answer to a sign-up field of the Environment's own (source `identity.profile.<key>`): treat it as what the person told you, never as something to authorize on when the person may edit it. Treat an absent claim as "not set", and when `custom_claims_overflow` is true read the value from the API instead of trusting the token to be complete, where the app already holds an API key; an app with none must still start, and treats an overflowed claim as "not set" ([mistakes.md](mistakes.md)).

```ts
import { TokenVerifier } from "@canopy-io/node";

declare const verifier: TokenVerifier;
declare const token: string;

// The Environment maps `plan` from identity metadata onto the access token.
interface PlanClaims {
  plan?: "free" | "pro";
}

export async function canExport(): Promise<boolean> {
  const claims = await verifier.verify<PlanClaims>(token);

  // Absent means not set, or not fitted: never a free pass.
  return claims.plan === "pro";
}
```

- With organizations on, read the organization through `orgContext(claims)`, which returns `{ orgId, orgRoles, orgRoleIds, staff }` or `null`, rather than off the raw claims. `orgRoles` is empty for a member holding no role at the organization node; authorize by evaluating, not by the list. `staff` is true for the developer's own staff (a role at the Environment root, `org_scope: "all"` on the token) inside a customer's organization: show it, since the organization sees each entry in its staff activity.

## Machine clients

A machine client (an OAuth client registered with `client_kind: machine`) is a principal of its own: it holds roles and obtains tokens for itself with the `client_credentials` grant. Its token has `type: "service"` and `sub` set to its `client_id`. Admit it only where machines are expected, and authorize it from its own grants with `principal_type: "service"`:

```ts
import {
  Canopy,
  LocalAuthorizer,
  TokenVerifier,
  type CanopyTokenClaims,
} from "@canopy-io/node";

const verifier = new TokenVerifier({
  environmentId: process.env.CANOPY_ENVIRONMENT_ID,
  // A person's Direct API token names the Environment.
  audience: process.env.CANOPY_ENVIRONMENT_ID,
  // The audience this API answers to, which a service token's `aud` names.
  serviceAudience: "https://api.example.com",
});
const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });
const authorizer = new LocalAuthorizer(canopy.client);

export async function mayImportOrders(
  token: string,
  nodeId: string,
): Promise<boolean> {
  // Only this route widens the verifier; everywhere else a service token is refused.
  const claims: CanopyTokenClaims = await verifier.verify(token, {
    alsoAllow: ["service"],
  });

  const { allowed } = await authorizer.evaluate({
    identity_id: claims.sub,
    principal_type: claims.type === "service" ? "service" : "identity",
    permission: "orders.import",
    node_id: nodeId,
  });

  return allowed;
}
```

- A client's grants are read from `GET /api/v1/oauth-clients/:id/grants`, so a scoped key needs `oauth_client.view`, and are cached apart from people's. `applyEvent` invalidates one from the `client_id` an assignment webhook carries in `data.metadata.client_id`; by hand, `authorizer.invalidate(clientId, { principalType: "service" })`.
- Never take the principal type from the request: read it off the verified claims.
- Without `serviceAudience` a service token is refused (`token.audience_unverified`); one minted for another API answers `token.audience_mismatch`.

## AI agents

An AI agent is a principal of its own on the Account, created under **Tenant → Agents** or with `canopy.agents.create`: owners who answer for it, the Environments it works in, roles in each like anyone, a credential of its own per Environment, and a suspend across the Account, in one Environment, or in one organization. It signs in as itself (`type: "agent"`, `sub` the agent's id, `sub_profile: "ai_agent"`), and acts for a signed-in person by exchanging that person's access token for a `delegated` one, which names the person (`sub`) and the agent (`act.sub`) and reaches only what both hold. The agent's side, with `CanopyAgent`:

```ts
import { CanopyAgent } from "@canopy-io/node";

const agent = new CanopyAgent({
  agentId: process.env.CANOPY_AGENT_ID ?? "",
  environmentId: process.env.CANOPY_ENVIRONMENT_ID ?? "",
  // A key pair is recommended: Canopy holds only the public half.
  credential: {
    kind: "key",
    credentialId: process.env.CANOPY_AGENT_CREDENTIAL_ID ?? "",
    algorithm: "ES256",
    privateKey: process.env.CANOPY_AGENT_PRIVATE_KEY ?? "", // PKCS #8 PEM
  },
});

// The agent's own work: its own roles answer.
export async function ownToken(): Promise<string> {
  const { accessToken } = await agent.token();

  return accessToken;
}

// Work for a signed-in person: only what the person and the agent both hold.
export async function tokenForPerson(
  personAccessToken: string,
): Promise<string> {
  const { accessToken } = await agent.actFor(personAccessToken);

  return accessToken;
}
```

- `token()` holds the agent's token until a minute before it expires; `actFor()` holds one per person, never past the person's own token. Neither has a refresh token: call again and the SDK asks Canopy only when it must. A secret credential is `{ kind: "secret", secret }`; on a custom auth domain pass `issuer` instead of `environmentId`.
- A refusal throws `CanopyError` with the OAuth error as its code: `oauth.invalid_client` for a credential that does not prove the agent or a suspended agent, `oauth.invalid_grant` once the person has signed out or for a person in an organization the agent is suspended in, and `oauth.invalid_request` with status `429` and `retryAfterMs` past the agent's own token limits. One address asking the token endpoint too often is answered `429` with `request.rate_limited`; `error.isRateLimited` is true for both.

The API's side: admit `agent` and `delegated` only on the routes an agent may call, and let `principalOf` name the subject of the check:

```ts
import {
  Canopy,
  LocalAuthorizer,
  principalOf,
  TokenVerifier,
} from "@canopy-io/node";

const verifier = new TokenVerifier({
  environmentId: process.env.CANOPY_ENVIRONMENT_ID,
  // A person's Direct API token names the Environment, and so do an agent's.
  audience: process.env.CANOPY_ENVIRONMENT_ID,
});
const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });
const authorizer = new LocalAuthorizer(canopy.client);

export async function mayTriageTicket(
  token: string,
  ticketNodeId: string,
): Promise<boolean> {
  // Only this route widens the verifier; everywhere else both are refused.
  const claims = await verifier.verify(token, {
    alsoAllow: ["agent", "delegated"],
  });

  const { allowed } = await authorizer.evaluate({
    // The person, the agent itself, or the person with acting_agent_id.
    ...principalOf(claims),
    permission: "tickets.triage",
    node_id: ticketNodeId,
  });

  return allowed;
}
```

- A delegated check allows only when the person and the agent both hold the permission at the node; the agent's refusal is `acting_agent_not_granted`. The API's evaluate takes the same `acting_agent_id`. `delegation(claims)` reads `{ identityId, agentId, credentialId }` off a delegated token, to record which agent acted.
- Both token types name the Environment in `aud`, whatever `audience` and `serviceAudience` say: the verifier accepts one only for the Environment it was built for.
- The agent's grants are read from `GET /api/v1/agents/:id/grants`, so a scoped key needs `rbac.view_assignments` beside `identity.view` and `hierarchy.view`, for the agent's own token and a delegated one alike.
- A suspend revokes no token already issued: it stays valid until it expires, an hour at most. What stops the agent is the check: its grants come back empty, and the authorizer holds an agent's grants for at most a minute, or drops them at once when the `agent.suspended` webhook reaches `applyEvent` (see Webhooks). Inside an organization that suspended the agent, the check refuses with `staff_entry_refused`.
- Canopy's own API refuses both token types: they are for the app's API only.
- Use `@canopy-io/node` 0.30.0 or later (`@canopy-io/nestjs` 0.11.0) for agents.

## Authorizing in-process

`LocalAuthorizer` asks Canopy "where may this identity act" once, then answers each check in-process by walking up the hierarchy. Keep one instance per process.

```ts
import { Canopy, LocalAuthorizer } from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });
const authorizer = new LocalAuthorizer(canopy.client);

export async function mayViewReports(
  identityId: string,
  nodeId: string,
): Promise<boolean> {
  // A grant at a parent node covers every node beneath it.
  const { allowed } = await authorizer.evaluate({
    identity_id: identityId,
    permission: "reports.view",
    node_id: nodeId,
  });

  return allowed;
}
```

- `scope` defaults to `node`; a `node` check without `node_id` is denied. Use `scope: "app_wide"` only for "holds it anywhere", such as showing a menu item.
- A decision is `{ allowed, reason, deny_id, organization_id }`. A denial carries `reason` (`permission_not_held`, `outside_grants`, `expired`, `not_yet_effective`, `denied`, `staff_entry_refused`, `acting_agent_not_granted`, `node_missing`, `node_unknown`). `node_unknown` is a node the hierarchy does not contain even after one more read (outside this Environment, deleted, or an id edited in a URL): a refusal, and `holdsAnywhereUnder`, `permissionsAt` and `permissionsAtMany` answer such a node as holding nothing. `denied` is a deny at the node or above it: it refuses whatever the grants allow, and no grant beneath it undoes it; `deny_id` names that deny, the same id the API's `403` carries in `error.data.deny_id`. `staff_entry_refused` is a node inside an organization that refuses staff, where only a role at the Environment root would allow: `organization_id` names the organization, the id the API's `403` carries in `error.data.organization_id` (`denial_reason` `STAFF_ENTRY_REFUSED`). Both ids are null on every other answer. `onDecision` / `onDenied` options hear every verdict after it is reached, with the whole decision; they are never awaited and cannot change it. A guard also reports to them the refusals it reaches before a check, which `evaluate` never answers: `identity_missing`, `org_missing` and `identity_unknown`. An exhaustive `switch` over `LocalDenialReason` needs all twelve.
- Use `@canopy-io/node` 0.29.0 or later. Canopy describes the grants of a person holding a role at the Environment root, while an organization of the Environment refuses staff, as authorization model 3; an older version fails closed for that person with `authorizer.model_version_unknown` (a `500`).
- To filter a list, do not call `evaluate` per row. `authorizer.accessibleNodes(identityId, permission)` gives the node ids the identity may see as a `Set` for an `IN (...)` filter (`nodes: null, complete: false` past `maxNodes`; `envWide: true` means no filter at all), and `authorizer.grantRoots(...)` gives the roots for a closure-table or path filter. Both name `excludedRoots`, the subtrees cut out from under a root: a deny's, and, under a grant at the Environment root, each organization that refuses staff. A roots filter must exclude them too. `authorizer.permissionsAt(identityId, nodeId)` lists what someone holds at one node, and `permissionsAtMany(identityId, nodeIds)` several nodes from one read. All three answer from the same cache as a check. The write that follows still checks its node.
- For a menu inside an organization, `authorizer.holdsAnywhereUnder(identityId, permission, orgId)` answers whether the permission is held at the organization or anywhere beneath it (`{ held, roots, excludedRoots }`); inside an organization that refuses staff, only grants at the organization or beneath it count. `app_wide` cannot, since it covers the whole Environment. It is a read for menus, never a guard: the write checks its own node.
- Answers are cached for at most 60 seconds (`ttlMs`, up to 300 000). That is the revocation delay unless webhooks reach `applyEvent` (see Webhooks). Use `canopy.permissions.evaluate` for a decision that must be fresh. A refresh sends the held grants' and hierarchy's `ETag`, and Canopy answers `304` when nothing changed, so the default costs one small request per active identity a minute: never raise `ttlMs` to save calls, since it only lengthens the revocation delay.
- A scoped API key needs the scope that reads each subject's grants (`identity.view` for a person, `oauth_client.view` for a machine client, `rbac.view_assignments` for an AI agent) and `hierarchy.view` for node checks. A read the key lacks the scope for is refused `403 authorization.denied`, and the check rejects with that `CanopyError`; a node a grant or deny names that the tree does not contain throws `CanopyAuthorizerError` (`authorizer.hierarchy_incomplete`) instead of answering `false`. Treat both as a broken integration (`authorizationErrorStatus` answers `500`), not a denial.
- Mapping failures to HTTP statuses: see [express.md](express.md).

## Webhooks

Check every delivery with `verifyWebhookSignature` before acting on it, over the body exactly as it arrived, then pass it to `authorizer.applyEvent` so a revocation reaches the next local check instead of waiting out `ttlMs`. Never hand-write the HMAC check.

```ts
import express from "express";
import {
  isWebhookEvent,
  LocalAuthorizer,
  verifyWebhookSignature,
  type WebhookDelivery,
} from "@canopy-io/node";

declare const app: express.Express;
declare const authorizer: LocalAuthorizer;
declare const webhookSecret: string;

app.post(
  "/webhooks/canopy",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const valid = await verifyWebhookSignature({
      headers: req.headers,
      rawBody: req.body as Buffer,
      secret: webhookSecret,
    });

    if (!valid) {
      res.sendStatus(401);

      return;
    }

    const delivery = JSON.parse(
      (req.body as Buffer).toString(),
    ) as WebhookDelivery;

    authorizer.applyEvent(delivery);

    if (isWebhookEvent(delivery, "organization.member.added")) {
      const { identity_id, role_id } = delivery.data.metadata;

      console.log(identity_id, role_id);
    }

    res.sendStatus(204);
  },
);
```

- Verify over the **raw bytes** received. Re-serializing parsed JSON changes spacing or key order and breaks the match; in Express, use `express.raw({ type: "application/json" })` on the webhook route.
- After a secret rotation the header briefly carries two signatures; either verifies. To roll the new secret out without a gap, pass both: `secret: [newSecret, oldSecret]`.
- A timestamp more than five minutes from the server's clock is refused as a replay (`toleranceSeconds` widens it; one that is not a finite number of 0 or more, such as `Number(undefined)`, rejects with a `TypeError`).
- `applyEvent` drops only the subjects a change names (an assignment, the holders a bulk assignment event lists in `metadata.affected`, `assignment.bulk_created` included, a membership, an identity's status, an AI agent suspended or resumed with `agent.suspended` or `agent.resumed`), everything for a role, permission, node or schema change and for `organization.staff_entry.changed` (an organization turning staff access on or off), and nothing for a profile edit. It returns what it did.
- A delivery reaches one process. Across several instances either fan it out over your own pub/sub, or run `authorizer.replayChanges({ cursor })` on every instance on an interval shorter than `ttlMs`, keeping the cursor it returns. Run `replayChanges` at startup too, to catch up on what a process missed while down.
- Deliveries are at-least-once. `X-Canopy-Webhook-Id` is the same across retries: use it as an idempotency key for your own handlers. `applyEvent` is safe to repeat.
- `identity.created` and `identity.updated` (account-scoped events) carry `profile_fields` in `metadata`: the keys of the sign-up answers set or changed, never the answers. Read the answers from `GET /api/v1/identities/:id/detail` when a handler needs them.
- `assignment.updated` says what changed: `metadata` has `role_id` and `node_id` as they are now, `previous_role_id` and `previous_node_id` as they were (the same when that part did not change), and `organization_id` (null outside an organization).
- Answer `2xx` quickly and do the work afterwards.
