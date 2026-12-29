# Mistakes to look for

Each entry: what goes wrong, and what to write instead. Use this list when reviewing an existing integration.

## Decoding a token instead of verifying it

`jwt.decode(token)`, or reading the payload with `atob`, accepts a forged token. Verify with `TokenVerifier`, or `CanopyTokenGuard` in NestJS. It also pins RS256, so `alg: none` and HMAC key confusion cannot get in.

## The wrong `audience` for the sign-in shape

A Hosted Login access token's `aud` is your OAuth `client_id`; a Direct API token's is the Environment's id. A verifier without `audience` rejects both with `token.audience_unverified`, and one naming only the client id rejects every Direct API token with `token.audience_mismatch`. Name the one your app signs in with, or list both to accept both, and never "fix" either error by skipping the check: `aud` is what stops a token minted for another client being accepted by your backend. An outside app's access token (an app another company makes, registered as **Another Company's App**) is signed with the same Environment keys as yours, so an API that checks only the signature and issuer accepts it. `TokenVerifier` and `CanopyTokenGuard` refuse it with `token.third_party_app_not_allowed`, even with that app's `client_id` in `audience`. Never fix that error with `allowThirdPartyAppTokens: true`, which is for the outside app's own code: on your API it lets another company call you as the person who signed in. A backend with no Canopy SDK checks both itself: `aud` is your own client's `client_id`, or the Environment's id for Direct API tokens, and `app_kind` is not `"third_party"`.

## A SAML app treated as an OAuth client

Looking for a client id and client secret to give an app another company makes that signs people in with SAML. A SAML app (**Integrations → SAML Apps**, `/api/v1/saml-apps`) is not an OAuth client and has neither. Give the app the Environment's **Sign-In URL**, **Issuer** and **Metadata URL** and the Environment's SAML signing certificate (`/api/v1/saml-signing-certificates`), and enter the app's entity ID and ACS URLs on the SAML app ([choosing.md](choosing.md), "Signing your people in to another company's app").

## Verifying without naming the issuer

Each Environment is its own issuer. A verifier for the wrong Environment rejects every token, and code that skips the issuer check accepts tokens from other Environments. Pass `environmentId`, or `issuer` for a custom auth domain.

## Deriving the issuer from an address the tokens do not name

`CANOPY_BASE_URL` with `environmentId` builds the issuer from the address the backend calls. When that is not the address on the tokens (a container reaching Canopy by an internal hostname), every token is refused with `Token was issued by "…", not "…"`. Do not loosen the check: pass `issuer` exactly as the token's `iss` reads and `jwksUri` at the reachable address. That address must be one Canopy serves: a loopback address or a `*.localhost` name. A Docker service name answers `404 auth.domain_host_not_served`.

## A provider's OAuth flow built beside Canopy

Signing people in with Google through `passport`, NextAuth or the provider's own SDK, then matching the email to a Canopy identity, leaves the application holding no Canopy token and duplicates what Canopy does: verifying the provider's answer, trusting only an email the provider verified, linking, and applying the organization's sign-in policy and MFA. Enable the provider for the Environment in the Console instead, and use the hosted button or the Direct API start URL ([choosing.md](choosing.md)).

## A sign-in page built only to carry the product's look

Moving from Hosted Login to the Direct API so the sign-in page can use the product's logo, colors, fonts, wording or its own CSS takes on MFA, passkeys, social sign-in, organization policy and account recovery, which the hosted pages already do. Brand the hosted pages instead (`/api/v1/branding`, [node.md](node.md)), per app where apps differ; when the sign-in must be on the product's own page, use the embedded form, which wears the same branding ([choosing.md](choosing.md)). Saving branding without reading the fonts and text keys lists, or without previewing, guesses at ids and wording the API then refuses.

## A sign-up form of your own beside Canopy's

An extra page after sign-up that asks for a company or an agreement to the terms, saved to the app's own table or to `metadata`, misses everyone who signs up another way (a social provider, an emailed code, single sign-on, an invitation), checks nothing the same way twice, and asks nobody who already exists. Define the question as a sign-up field instead (`signup_fields` on `PATCH /api/v1/branding`, or the **Fields** tab of the Branding editor): every form asks it, a required one is asked of everyone at their next sign-in, and the answer is kept on the identity in `profile` ([choosing.md](choosing.md), "A sign-up field or `metadata`").

## A person's answers written into `metadata`

Writing what the person typed into `metadata`, from the app's own form or its backend, mixes what the person said with what the backend decided, and a custom claim read from `metadata` then carries text the person chose. Answers belong in `profile`, which `GET /api/v1/identities/:id/detail` returns and `PATCH /api/v1/identities/:id` changes by field key; `metadata` holds only what your backend sets. Nothing written to `metadata` becomes an answer, and replacing `metadata` never changes one.

## The held sign-in ignored

A Direct API sign-in can answer `requires_profile_completion: true` with `profile_completion` (`completion_token`, `fields`, `expires_at`) and no tokens, after every factor has cleared, for a person who owes an answer to a required sign-up field; in `@canopy-io/browser` it is the step `profile-completion-required`. Code that reads `access_token` from every `200`, or whose `switch` over `SignInStep` has no branch for it, leaves the person stuck with no session. Ask the fields it lists and send them with `completion_token` to `POST /v1/identity/auth/login/profile` (`completeProfile` in the browser client), which answers the session the sign-in would have ([choosing.md](choosing.md), "A form of your own"). A refresh is never held; through Hosted Login a silent request for that person answers `interaction_required`, and the hosted pages ask the fields.

## A name the sign-up fields do not ask

With nothing saved, sign-up asks for an email and a password alone. Sending `first_name` or `last_name` to `/register`, `/accept-invite` or `signUp` while the Environment's list does not hold it is refused with `400 auth.signup_fields_invalid` (code `not_asked`), as is a `profile` key that is no field. Read `signup_fields` from `GET /v1/identity/auth/config` (`getConfig()`) and send only what it lists, or add the names to the list.

## A sign-in `state` that is not tied to the browser

A social sign-in's `state` kept in a server-side set or map of pending states, and accepted from any request that presents one, protects nothing: an attacker starts a sign-in with their own provider account, takes the `state` and `sso_token` from their own return URL, and sends someone else that link, who ends up signed in as the attacker. Keep the `state` in the browser that started the sign-in (an httpOnly, `SameSite=Lax` cookie, or that browser's session) and compare against it on return.

## A social sign-in's refusal treated as a crash

A Direct API social sign-in returns to `return_url` with `error` when Canopy refuses it, and `POST /v1/identity/auth/sso/authenticate` can still refuse the session. Show the reason on the sign-in page; do not retry, and do not fall back to creating the account yourself. The codes: `social.no_identity` (no account with that email and self-signup is off, or the account is not a member of this Environment), `social.email_unverified` (the provider did not verify the email, so it can neither link nor create an account), `social.identity_sso_managed` (the account signs in through its organization's SSO), `auth.account_deactivated`, `social.provider_not_enabled`, `social.sign_in_invalid` (the provider's answer failed verification) and `social.provider_unavailable`. An organization whose policy does not allow the provider refuses at `sso/authenticate` with `403 organization.sign_in_method_not_allowed`, or `403 organization.sso_required` when it requires SSO. Always check the `state` you sent before reading anything else on the return URL.

## A WebAuthn flow built beside Canopy

Registering passkeys and verifying assertions in the application (with `@simplewebauthn/server` or any other library), then looking the person up in Canopy, leaves the application holding no Canopy session and storing credentials of its own. Canopy already keeps the identity's passkeys, as a second factor or to sign in with, and verifies them: run only the browser ceremony against Canopy's options (`/login/passkey/options` and `/verify`, [choosing.md](choosing.md)), or let the hosted page do it.

## The browser's `Origin` forwarded on the passkey calls

A backend that relays `POST /v1/identity/auth/login/passkey/options` and `/verify` sends no `Origin` header: not the browser's, and not the app's own URL. The API reference lists `403 auth.origin_not_allowed` for these calls; that refusal is for a request carrying an `Origin` the Environment does not list, which only a browser calling Canopy directly sends. A server-side call without one is never refused for it. The page's origin is still checked: it is inside the signed `response`, against the Environment's `webauthn_origins`. Copying `request.headers.origin` (or the app's own URL) onto the call makes Canopy judge it as a browser's request, and refuse it with that `403` unless the site is on the Environment's allowed web origins.

## A passkey sign-in's refusal treated as a crash

`POST /v1/identity/auth/login/passkey/options` and `/verify` refuse by code. Show the reason and offer the other ways in; never retry with the same `passkey_token`, and treat a dismissed browser prompt (`NotAllowedError`) as nothing to report. The codes: `403 auth.passkey_login_disabled` (the Environment has passkey sign-in off: read `passkey_login_enabled` from `GET /v1/identity/auth/config` and show no button), `401 auth.passkey_sign_in_expired` (the token was spent, expired after five minutes, or belongs to another Environment: start again from `options`), `401 auth.passkey_user_verification_required` (the authenticator did not check it was the person, so it cannot sign in alone), and `401 auth.invalid_credentials` (a passkey Canopy does not know, one bound to another relying party, or a signature that did not verify). An organization whose policy does not allow passkeys refuses with `403 organization.sign_in_method_not_allowed`.

## Working around a plan refusal

After `403 plan_feature_unavailable` or `409 plan_limit_exceeded`, retrying, calling another route, switching to another credential, or building the feature anyway gets nowhere: the Account's plan does not include it. Organizations, multi-factor authentication for end users, passkey sign-in and a third social provider in one Environment start on Starter. Stop, tell the person which plan lifts it (`data.required_plan`), and let them decide. An end user is answered `403 auth.not_available` instead, which names no plan on purpose: show it as not available, and never tell the application's own users which plan the Account is on.

## An account key in a running backend or a browser

An account key acts on the whole Account and in every Environment of it. In a backend's environment variables it turns any leak of that service into control of the Account; in a browser it is public. A backend uses an Environment key for its own Environment; an account key lives only in a provisioning script or CI secret ([choosing.md](choosing.md)).

## An Environment route called with an account key and no Environment

An account key does not know which Environment to act in. Without `X-Canopy-Environment` every Environment-level route (roles, identities, auth settings, webhooks) answers `400 api_key.environment_required`. Set `environmentId` on the client, or on the call ([node.md](node.md)); the Account's own routes need none.

## An account key holding `admin_governance.manage` it does not need

A key with `admin_governance.manage` composes and grants administrator roles. Canopy refuses a role or grant beyond the key's own scopes, and never lets a key hand out governance itself, but within those bounds the key decides who administers the Account. Give it only to a script whose job is administration; a script that provisions Environments needs `application.manage` and the settings scopes, not governance.

## Giving an agent a full-access key

A full-access key holds every permission in its Environment, and an agent acts as whatever it holds: one misread instruction can change roles, identities or settings nobody meant it to touch. Give an agent that works in Canopy a key of its own with only the scopes it calls and an expiry, so the audit log tells it apart from every other caller; an agent calling the app's own API is an agent of its own with its own credential, never a key ([choosing.md](choosing.md)).

## Giving an agent an account key it does not need

An account key reaches the whole Account and every Environment in it. An agent whose job is one Environment holds that Environment's key; an account key, always scoped, is only for an agent whose job spans Environments, and never with `admin_governance.manage` unless administering is its job ([choosing.md](choosing.md)).

## An agent holding the person's own token

An agent that acts for a signed-in person with that person's access token holds everything the person holds, and the API cannot tell the agent from the person. Create the agent under **Tenant → Agents** and exchange the person's token for a `delegated` one with `CanopyAgent`'s `actFor`: it reaches only what both hold, names both, and is audited. The API admits it only on routes that allow `delegated` and authorizes it with `principalOf(claims)` ([node.md](node.md), [nestjs.md](nestjs.md)).

## Calling `evaluate` on every request

`canopy.permissions.evaluate` in a hot path puts Canopy in every request: latency, rate limits, and an outage that takes the application down with it. Use `CanopyGuard` or `LocalAuthorizer`. Keep `evaluate` for a single decision that must have no staleness.

## Treating "could not decide" as "denied", or as "allowed"

Catching every authorization error and returning `403` hides an outage and a misconfiguration behind what looks like policy. Catching and allowing is worse. Map them apart: `403` denied, `503` Canopy unreachable, `500` broken integration. `authorizationErrorStatus` gives the status ([express.md](express.md)).

## A fresh verifier or authorizer per request

`new TokenVerifier()` or `new LocalAuthorizer()` inside a handler discards the key-set and grant caches each time, so every request goes to the network. Create them once per process.

## `app_wide` on a resource that belongs to a node

`scope: "app_wide"` asks whether the identity holds the permission **anywhere**. Guarding a document that belongs to one region that way lets someone from another region in. Use the default `node` scope at the resource's node.

## Checking a node other than the one the action writes to

A guard is only as narrow as the node it checks. Checking at the organization, the region or any other ancestor because the person holds the permission "somewhere in there" lets them act on every record beneath it. `authorizer.holdsAnywhereUnder(identityId, permission, nodeId)` and `scope: "app_wide"` answer that "somewhere" question for showing a menu; neither is a guard. Check the node the action writes to: the record's own node, with the default `node` scope.

## A node or organization taken from the caller

A `node_id` or `org_id` read from a query string, header or request body lets the caller pick where their check runs. Take the organization from the verified token, and the node from the route plus your own records.

## A staff refusal treated as a bug

`staff_entry_refused` (`403 authorization.denied` with `denial_reason` `STAFF_ENTRY_REFUSED` from the API) is the organization's own decision: it has turned staff access off, so a role at the Environment root grants nothing inside it. Re-checking with `scope: "app_wide"`, assigning the person a role inside the organization from code, or retrying gets around the customer's choice. Show that the organization has turned staff access off, naming `organization_id`, and stop. A `@canopy-io/node` older than 0.29.0 (`@canopy-io/nestjs` older than 0.10.0) does not know the authorization model that describes the refusal, and fails closed with a `500` (`authorizer.model_version_unknown`) for anyone holding a role at the Environment root while an organization of the Environment refuses staff: upgrade it.

## A secret in the browser

A `cnpy_…` API key or an OAuth client secret in front-end code, or in an environment variable prefixed for the browser (`NEXT_PUBLIC_`, `VITE_`). Only the `pk_…` publishable key, the `client_id` and the issuer URL are public.

## Mishandling the refresh token

Storing a `web` refresh token in `localStorage` (it is an httpOnly cookie for a reason), parsing it, or keeping an old one after a refresh. Replaying a rotated refresh token, through the Direct API or Hosted Login, ends the session it belongs to, every token descended from the same sign-in, and the person signs in again on that device. A backend proxy overwrites its stored token on every refresh. Requests that refresh together within 30 seconds, from a confidential client or a backend proxy, are forgiven and all answered with the same new refresh token, so a lock or a shared store built to serialize them is unneeded.

## A browser app's site listed on the wrong Environment

Allowed web origins are each Environment's own list. A site listed only on the development Environment is a stranger to production: its Direct API calls answer `403 auth.origin_not_allowed`, and a public client's `/oauth/token` answers `403 access_denied` (`@canopy-io/browser` raises `CanopyAuthError` with that code). An empty list admits no other site. List each origin on the Environment its build talks to, and do not answer the refusal by retrying. The same refusal meets a backend that copies its browser's `Origin` header onto its own call to Canopy: a server-side call sends none, which is not judged, and forwards one only with the Environment's secret API key. A passkey needs no `Origin` header either; its origin is checked inside the signed `response`.

## A front-end permission check as the only check

Hiding a control with `checkPermission`, `usePermission`, `<Can>`, `CanopyPermissions` or `*canopyCan` and letting the backend accept the request it would send. The browser is the caller's to change, and its answers are held until the token is refreshed. Gate the UI there and authorize the request in the backend as well ([choosing.md](choosing.md), "What a front-end permission check is for").

## A scope the OAuth client was not registered for

`scopes: [..., "permissions"]` on a client created with the default scopes (`openid`, `profile`, `email`) makes Canopy answer the sign-in with `invalid_scope`, and nobody can sign in. Request only the scopes the client's **Scopes** list; the permission checks work without `permissions`, asked from the API.

## Front-end permission checks re-asked or cached by the app

A timer, an effect that re-checks, a cache in the app's own state, or a `fetch` to `/v1/identity/auth/me/permissions/evaluate` beside the SDK. The browser client already asks once per token for each check, batches the rest, and answers the common ones from the token itself; anything added multiplies the requests every visitor's browser makes. Read the answer from the SDK (`getPermissionState`, `usePermission`) and let it decide when to ask.

## A public client's tokens in `localStorage`

A public client has no secret, which is not permission to keep its tokens where any script on the page can read them. Keep them in memory (`@canopy-io/browser` does), and get new ones after a reload with `prompt=none` ([spa.md](spa.md)). `sessionStorage` holds only the PKCE verifier for the round trip.

## The wrong client type

An app with a backend registered as a public client puts tokens in the browser for no reason; a single-page app with no backend registered as a confidential one ships the secret to the browser, which makes it public anyway. Pick by where the code exchange runs. A public client that sends a secret is refused with `invalid_client`, and the type cannot change after registration: register a new client.

## A silent sign-in that retries

`prompt=none` answered with `login_required` or `interaction_required` means the person has to sign in. Show the sign-in button; retrying silently loops. Sign out through both `/oauth/revoke` and the end-session endpoint, or the next silent attempt signs the person straight back in.

## Webhooks verified over re-serialized JSON

`JSON.stringify(req.body)` is not the body that was signed. Keep the raw bytes for the HMAC, compare in constant time, and compare each value of `X-Canopy-Signature` separately, so the second value during a secret rotation still matches.

## A custom claim read as complete when the token says it overflowed

The custom claims an Environment maps onto a token are added in order within a size limit; the ones past it are left off and the token carries `custom_claims_overflow: true`. Code that reads `claims.plan` and treats its absence as "no plan" then denies a Pro customer whose claim did not fit. Keep every custom claim optional, treat an absent one as "not set", and when `custom_claims_overflow` is true read the value from the API (the identity's or organization's metadata) instead of the token.

That read is for an app that already holds an API key. An app that only verifies tokens needs none, and must not start needing one for this: create the client only when `CANOPY_API_KEY` is set, never make the key required at startup, and without it treat an overflowed claim as "not set". An app that refuses to start without a key it was never given fails every request, not just the rare overflowed one.

## A token used as a database

Mapping a dozen metadata keys onto the access token to save a request puts a few kilobytes in every `Authorization` header and runs into the claims' size limit, where the later claims are silently left off. Map the few facts a request must decide on (`plan`, a tenant's tier), keep names you cannot change (the reserved ones are refused on save), and read the rest from the API when a request needs it.

## A scoped API key without the read scopes

The guard and `LocalAuthorizer` read grant roots (`identity.view` for a person, `oauth_client.view` for a machine client, `rbac.view_assignments` for an AI agent) and the hierarchy (`hierarchy.view`). Canopy refuses a read the key lacks the scope for with `403 authorization.denied`, which shows up as `500`s on guarded routes, never as an empty tree. Add the scopes; do not catch the error.

## The embedded form behind the Hosted Login provider

Rendering `<SignInForm>` or `<AccountForm>` inside `<CanopyProvider>`, or `<canopy-sign-in-form>` or `<canopy-account-form>` on a page `provideCanopy` resumes, sends every visitor to Canopy's hosted sign-in first. Put the form's page outside the provider, or pass `resume: false`, and read its session from the Direct API client, not from `useAuth()` or `CanopyAuth`.

## The embedded form swapped out on the session

Hiding the form as soon as the Direct API client reads signed in. When a person sets up a second factor, the client is signed in while the form still shows their recovery codes, which they never see again. Swap the form out on `onSignedIn` (`(signedIn)` in Angular), and on a session `start()` restored.

## The embedded form's Direct API on another site

A `baseUrl` on a different site from the page answers `cross_site_cookie`, or signs in once and ends the session on the next reload: the browser drops the refresh cookie as third-party. Serve the Direct API from a custom auth domain on the page's site, or a same-site proxy. In Next.js, the package's own proxy does this.

## Emailed links sent to the app before its pages exist

Setting the Environment's **Auth email links land on** to the app's origin sends every verification, password-reset and invitation email that names no OAuth client to `/verify-email`, `/reset-password` and `/accept-invite` there. Render the embedded sign-in form on all three, outside any sign-in guard, before changing the setting, or every such link lands on a page that does not exist.

## Account screens built by hand beside the account form

A profile page, a password change, second-factor setup, a sessions list or linked accounts written by hand against `/v1/identity/auth/*` for a Direct API app re-does what the embedded account form does: the step-up before each change, recovery codes after a first factor, passkey ceremonies, and leaving out what the person may not do. Render `mountAccount`, `<AccountForm>` or `<canopy-account-form>` ([choosing.md](choosing.md), "The embedded account form"). When the screens must be the app's own, use the Direct API client's account methods, which hold the step-up proof in memory and send it only where it is read; never keep a step-up token in `localStorage`, `sessionStorage` or a cookie of your own.

## The account form for a Hosted Login session

The account form acts only for a session the Direct API opened, on the same Direct API client. In Next.js a Hosted Login session makes `accountFormProps()` throw `CanopyConfigError` and the proxy answer the form's calls with `403 hosted_session`; elsewhere the form takes only a Direct API client, never the Hosted Login one. A passkey or security key added through it is bound to the app's domain, which the hosted pages cannot use. Link a person signed in through Hosted Login to Canopy's hosted security page instead. For the same reason, do not guard the account form's route with `<RequireAuth>` or `canopyAuthGuard`: they read the Hosted Login session and send a Direct API user to the hosted sign-in.

## The account form's end of session left unhandled

With no session, or once it ends (signing out everywhere with **Sign out this device too** included), the account form says so, has no sign-in button and does not navigate. Without `onSessionEnded` (`(sessionEnded)` in Angular, or the `canopy-account:session-ended` event) the person is left on a dead page. Send them to sign in from that callback.

## `start()` called before the account form mounts

On the page a social account link comes back to, the Direct API client's `start()` takes the return out of the address and claims the link. Called before the form mounts, the link is still made but the form opens without saying so, or why it was refused. Mount the form first and let it call `start()`, or call `start()` after it.

## A Next.js app signing in from the browser

Using `@canopy-io/react` or `@canopy-io/browser` in a Next.js app that has a server of its own, or both beside `@canopy-io/nextjs`. The page then renders signed out on the server, a second sign-in runs in the browser, and tokens sit in browser memory. Sign in on the server with `@canopy-io/nextjs` and hand client components `clientSession` ([nextjs-app.md](nextjs-app.md)). Switching organization there is the one browser call: `switchOrganization` on a Direct API client with `session: "server"`, through the proxy, then `router.refresh()`, never `useOrganization()` from `@canopy-io/react`.

## Signing in inside an embedded web view

A phone app that loads Canopy's hosted sign-in in a `WKWebView`, an Android `WebView` or a Flutter web view widget can read everything typed into it, which is why the OAuth guidance for native apps (RFC 8252) rules one out, and the person's Canopy session in the system browser does not carry over to it. Open the system browser instead (a browser sheet on iOS, a Custom Tab on Android): Canopy's mobile SDKs do ([ios.md](ios.md), [android.md](android.md), [flutter.md](flutter.md)). A sign-in that must stay inside the app is the SDK's embedded form over `CanopyDirectClient` with a **Native** publishable key ([choosing.md](choosing.md), "Phone apps"), never a scraped hosted page.

## A phone app's `https` return address the phone cannot verify

Registering an `https` redirect address for a phone app and stopping there. The phone hands the address to the app only when the domain names that app, so each of these leaves the sign-in in the browser with nothing to return to:

- The address is on Canopy's own sign-in host (`https://auth.canopy-io.com/...`). Canopy serves the files a phone checks on a custom auth domain only; an Environment without one uses a private-use scheme (`com.example.app:/callback`).
- The client names no app. Fill in **Phone App** in the client's **Edit OAuth Client** dialog (`ios_app`, `android_app` over the API), on the public client the app signs in with.
- The path is not the client's own. The files name `/app/<client_id>/` for each client and nothing else: register `https://<custom auth domain>/app/<client_id>/callback` and `/app/<client_id>/signed-out`.
- The app does not declare the domain: **Associated Domains** with `applinks:` and `webcredentials:` on iOS, an `android:autoVerify="true"` intent filter on `com.canopyio.CanopyRedirectActivity` on Android.
- The Android fingerprint is another certificate's. A debug build, the upload key and Play's app signing key each have their own; name every one that signs a build people install. `adb shell pm get-app-links <package name>` reads `verified` when it matches.
- The app runs on iOS before 17.4, where the browser sheet cannot return to an `https` address and the SDK throws its unsupported-redirect error.

The steps are in [ios.md](ios.md), [android.md](android.md) and [flutter.md](flutter.md), "A verified link on a custom auth domain".

## `prompt: .none` in Swift

In `canopy-ios`, a sign-in with no page is `SignInOptions(prompt: .silent)`. Written `prompt: .none`, Swift reads its own "no value" for an optional: it compiles, sends no `prompt`, and the form shows. `SignInOptions.Prompt.none` does not exist. Android (`SignInOptions.Prompt.NONE`) and Flutter (`CanopyPrompt.none`) keep their names.

## A phone app signed out only on the device

Clearing the app's own state instead of signing out through the SDK leaves the person's Canopy session alive in the system browser, so the next sign-in comes straight back signed in with no form, as the same person. Call the SDK's `signOut()`: it forgets the session, revokes its refresh token, then opens Canopy's end-session page with the ID token as the hint. Register the app's sign-out address (`com.example.app:/signed-out`) under **Post-logout redirect URLs** and pass it as the post-logout redirect: without one the person is left on Canopy's signed-out page to close the browser themselves, and when the revocation got no answer the app cannot be told whether Canopy ended the session. `signOut()` forgets the session on the device first, so when it throws the person is already signed out of the app: the unreachable error means Canopy may not have ended the session, and a store error means the device could not delete it (the next launch still starts signed out). Never treat a thrown `signOut()` as "still signed in". To show the form to someone already signed in to Canopy, sign in with the login prompt (`prompt: .login`, `Prompt.LOGIN`, `CanopyPrompt.login`) rather than signing them out.

## A phone app's issuer that redirects

The mobile SDKs follow no redirect. An `issuer` or `baseURL` (`baseUrl` on Android and Flutter) whose address answers with one fails every call with the unreachable error, whose `reason` names the origin the redirect pointed to. Set it to that final address. A refresh that meets a redirect keeps the session.

## Tokens copied out of the mobile SDK

Copying the access or refresh token into `UserDefaults`, `SharedPreferences`, DataStore, `shared_preferences`, a database or a plain file puts it where a backup, a rooted device or another library can read it. The SDKs already keep the session in the Keychain on iOS and encrypted under an Android Keystore key on Android, never moved to another device, and refresh it. Ask `getAccessToken()` for every call to your API, and keep nothing. `CanopyDirectClient` keeps a native key's refresh token the same way; an app calling the Direct API without an SDK stores it in the Keychain or the Android Keystore for the same reason.

## A closed sign-in shown as an error

The person closing the browser sheet or Custom Tab is a choice, not a failure: `CancellationError` on iOS, `CanopyError.Cancelled` on Android, `CanopyCancelledException` in Flutter. Leave the sign-in button where it was and show nothing. On Android, `CanopyError.Cancelled` is not the coroutine's `CancellationException`: a `catch (Exception)` around a suspend call must rethrow the latter.

## A phone app's permission check as the only check

Showing or hiding a control with the mobile SDKs' `checkPermission` or Flutter's `CanopyCan`, and letting the app's API accept the request it sends. Anyone can change what their own phone runs, and an answer is held until the token is refreshed. Gate the screen on the device and authorize every request in the API, which verifies the token with `audience` set to the app's `client_id` ([choosing.md](choosing.md), "What a front-end permission check is for").

## A lazy list that checks each row on its own

A SwiftUI `List` or `LazyVStack`, a Compose `LazyColumn` or a Flutter `ListView.builder` builds rows as they scroll into view, on different frames, so rows that each ask for their own permission fall outside the SDK's 8 millisecond window and send a request each. Ask for every row with one `checkPermissions` call when the list's data arrives, and let each row read its answer with `getPermissionState` (or, in Flutter, its `CanopyCan`), which finds it held.

## Sign-in screens or Direct API calls written by hand in a phone app

A SwiftUI, Compose or Flutter sign-in screen that posts to `/v1/identity/auth/login` with `URLSession`, OkHttp or `package:http`, then a second-factor screen, a sign-up screen and a reset screen beside it, re-does what the SDK's embedded form draws: every sign-in method the Environment turns on, its sign-up fields and **Finish your profile**, second factors and their setup, recovery codes, CAPTCHA, invitations, the Environment's words and languages, and keeping the refresh token in secure storage. Show `CanopySignInView` (`CanopyUI`), `CanopySignIn` (`com.canopy-io:canopy-android-ui`, or `canopy_flutter`), and `CanopyAccountView` or `CanopyAccount` for the person's security settings ([ios.md](ios.md), [android.md](android.md), [flutter.md](flutter.md), "Sign-in inside the app: the embedded forms"). When the screens must be the app's own, call `CanopyDirectClient`, never the routes, and handle every `SignInStep`.

## A web publishable key in a phone app

The Direct API client and the phone forms sign in with a key whose **Used by** is **Native**: its session returns the refresh token in the response body for the SDK to keep. A web key's session delivers it as a cookie, which the session keeps for its whole life, and its `nativePasskeysAvailable` is always `false`. Create a native key for each app; a released app carries it in its binary, so ship a replacement before revoking one.

## Custom CSS expected to style a phone form

The phone forms are drawn with the platform's own views, not a web page. They read the Environment's look as values (colors, fonts by family, radius, card, logo) and lay the app's `CanopyFormAppearance` over it. The hosted pages' **Custom CSS**, **Page Template**, header, notice and footer content and background images never reach them, and neither do `--hp-*` tokens. Set the app's colors, radii, fonts and logo through `CanopyFormAppearance` (in Flutter, as `appearance` or a `CanopyFormAppearanceScope`; the Flutter form never reads the app's `ThemeData`, and the Android library uses no Material, so pass the theme's colors in). A heading or body font must be a family the app bundles: Canopy sends no font files, and a font the device lacks is drawn in the system font.

## A passkey control shown without checking

A **Sign in with a passkey** button, or an add-a-passkey action, on a form of the app's own that never reads `getConfig().nativePasskeysAvailable` (and in Flutter `deviceSupportsPasskeys()`; iOS 16, Android 9) fails for every person when it is `false`: each passkey call is refused with `403 auth.native_passkeys_unavailable`. Show the control only while both hold, as the embedded forms do; they leave it out otherwise. It turns `true` once the Environment has a relying party a phone can use (its **Relying-party id** with **Use this domain for passkeys in phone apps** on, or an active custom auth domain) and an active public OAuth client names the app under **Phone app**. On iOS the app also declares `webcredentials:<that domain>`, or every prompt fails with `passkey_failed`. `passkey_cancelled` is the person closing the prompt: show nothing.

## A phone form's session read from the Hosted Login client

`CanopyClient` and `CanopyDirectClient` keep separate sessions. After the embedded form signs someone in, `CanopyClient.getSnapshot()` still reads signed out, and in Flutter `CanopyScope`, `CanopySignedIn`, `CanopySignedOut` and `CanopyCan` read only a `CanopyClient`. Read the session, the access token and the permission checks from the `CanopyDirectClient` the form was given, and verify its tokens with the Environment's id as `audience`, not the OAuth `client_id`.

## The person read from `claims` on a Direct API session

On iOS and Android, a `CanopyDirectClient` snapshot's `claims` is always empty (`nil`, `null`): a Direct API session has no ID token. An app moved from `CanopyClient` that keeps `snapshot.claims?.email` shows no one. Read the person from `snapshot.identity` (`email`, `firstName`, `lastName`) or `getIdentity()`, and replace every `claims` read the same way. In Flutter the Direct API snapshot has no `claims` at all.

## A phone form with no return address

Without `returnURL` (`returnUrl` on Android and Flutter), the sign-in form leaves the single sign-on and social buttons out and the account form offers no provider to link; on iOS a debug build stops on an assertion. Register a return address on the app's scheme (`com.example.app:/sso`) under **Redirect URLs** and pass it. On Android its scheme is the `canopyRedirectScheme` placeholder, so `CanopyRedirectActivity` receives it.

## The Android form padded for the system bars twice

`CanopySignIn` and `CanopyAccount` keep clear of the system bars and the keyboard through the window insets no ancestor has consumed. Inside a `Scaffold` that pads its content with the inner `PaddingValues`, call `consumeWindowInsets` with them too, or the form keeps clear of the same bars twice. Draw the form inside an activity or fragment, whose view model store holds it.
