---
name: canopy
description: Integrate Canopy authentication and hierarchical authorization into an app: a JavaScript or TypeScript backend with @canopy-io/node or @canopy-io/nestjs, a single-page app with no backend with @canopy-io/browser, or @canopy-io/react in React and @canopy-io/angular in Angular, a Next.js app signed in on its server with @canopy-io/nextjs, or a phone app with Canopy's iOS SDK (the Swift package Canopy, and CanopyUI for the embedded sign-in and account forms), Android SDK (com.canopy-io:canopy-android, and com.canopy-io:canopy-android-ui for the forms) or Flutter plugin (canopy_flutter), through Hosted Login or sign-in inside the app. Use when a project imports @canopy-io/*, imports Canopy or CanopyUI in Swift, com.canopyio in Kotlin or package:canopy_flutter in Dart, calls the Canopy API, verifies Canopy access tokens, checks Canopy roles or permissions, handles Canopy webhooks, or the user mentions Canopy, including for an iOS, Android or Flutter app or a sign-in screen inside one.
license: MIT
---

# Integrating Canopy

Canopy handles sign-in, an organizational hierarchy and role-based access control as a service. An application integrates it in three parts: an end user (an **identity**) signs in and receives an RS256 access token; the backend **verifies** that token locally; the backend **authorizes** each request by asking whether the identity holds a permission at a node of the hierarchy.

Six official packages, all TypeScript:

- `@canopy-io/node`: the client. Calls the API, verifies tokens (`TokenVerifier`), authorizes in-process (`LocalAuthorizer`). Zero runtime dependencies; also runs in browsers, Workers and Deno.
- `@canopy-io/nestjs`: the NestJS integration. `CanopyModule`, `@RequirePermission`, `CanopyGuard`, `CanopyTokenGuard`, `@InjectCanopy()`. Installs `@canopy-io/node`.
- `@canopy-io/browser`: sign-in for a single-page app with no backend, as a public OAuth client through Hosted Login (`createCanopyBrowserClient`; tokens in memory), or through the Direct API (`createCanopyDirectClient`). The embedded forms are on their own paths: `mountSignIn` from `@canopy-io/browser/sign-in-form`, `mountAccount` from `@canopy-io/browser/account-form`. Zero runtime dependencies.
- `@canopy-io/react`: the same for a React app. `<CanopyProvider>`, hooks (`useAuth`, `useUser`, `useAccessToken`, `usePermission`, `useOrganization`, `useOrganizationList`) and components (`<SignedIn>`, `<SignedOut>`, `<RequireAuth>`, `<Can>`) over `@canopy-io/browser`, which it installs and re-exports. The embedded forms: `<SignInForm>` from `@canopy-io/react/sign-in-form`, `<AccountForm>` from `@canopy-io/react/account-form`.
- `@canopy-io/angular`: the same for an Angular app. `provideCanopy`, the `CanopyAuth` and `CanopyPermissions` signal services, `canopyAuthGuard`, `canopyAuthInterceptor`, and the `*canopyCan`, `*canopySignedIn` and `*canopySignedOut` directives, over `@canopy-io/browser`. The embedded forms: `<canopy-sign-in-form>` from `@canopy-io/angular/sign-in-form`, `<canopy-account-form>` from `@canopy-io/angular/account-form`. ESM only.
- `@canopy-io/nextjs`: sign-in on a Next.js server as a confidential client. `canopyProxy` (the proxy that answers sign-in, the callback and sign-out, and refreshes), `auth()` with `can()` for server components, route handlers and server actions, and `clientSession` with `@canopy-io/nextjs/client` for client components. The embedded forms: `<SignInForm>` from `@canopy-io/nextjs/sign-in-form` with `await signInFormProps()`, `<AccountForm>` from `@canopy-io/nextjs/account-form` with `await accountFormProps()`. Installs `@canopy-io/node`; Node.js runtime.

`@canopy-io/node` and `@canopy-io/nestjs` need Node 18 or later.

Three SDKs for phone apps, each signing in through Hosted Login in the system browser as a public client (`CanopyClient`), or inside the app through the Direct API with a native publishable key (`CanopyDirectClient`) and the embedded sign-in and account forms drawn with the platform's own views, keeping the session in the platform's secure storage, and checking permissions to decide what a screen shows:

- `Canopy`, the Swift package from `canopy-ios`, for iOS 15 or later: `CanopyClient`, `CanopyDirectClient`; its second product `CanopyUI` has `CanopySignInView` and `CanopyAccountView`. [references/ios.md](references/ios.md)
- `com.canopy-io:canopy-android`, from Maven Central, for Android 7.0 or later: `com.canopyio.CanopyClient`, `CanopyDirectClient`, suspend functions; `com.canopy-io:canopy-android-ui`, beside it, has the Compose forms `CanopySignIn` and `CanopyAccount`. [references/android.md](references/android.md)
- `canopy_flutter`, from pub.dev, for Flutter on iOS and Android, over the two native SDKs: `CanopyClient`, `CanopyScope`, `CanopySignedIn`, `CanopySignedOut`, `CanopyCan`, and `CanopyDirectClient` with the forms `CanopySignIn` and `CanopyAccount`. [references/flutter.md](references/flutter.md)

Other languages have no SDK: generate a client from `https://canopy-io.com/openapi/api.json`.

## Decide first

Before writing any sign-in code, settle two questions with the user. Getting them wrong only shows up in a real browser on the production domain. [references/choosing.md](references/choosing.md) has the detail.

1. **Who renders the sign-in screen?**
   - **Direct API:** the sign-in form is on the application's own page and calls `/v1/identity/auth/*` with a publishable key (`pk_…`). Use the embedded form the SDK draws (`mountSignIn`, `<SignInForm>`, `<canopy-sign-in-form>`) rather than building the screens: it already has MFA, passkeys, social and SSO sign-in, and the Environment's branding and languages ([references/choosing.md](references/choosing.md), "The embedded sign-in form"). For the person's own security settings, use the embedded account form (`mountAccount`, `<AccountForm>`, `<canopy-account-form>`) rather than building account screens ("The embedded account form"); a Hosted Login app links to Canopy's hosted security page instead. A sign-in can be held until the person answers a required sign-up field (`requires_profile_completion`, the step `profile-completion-required`): the embedded form asks it, and a form of your own must finish it with `completeProfile` ([references/choosing.md](references/choosing.md), "A form of your own").
   - **Hosted Login:** Canopy renders it; the application is an OAuth 2.0 / OIDC client (authorization code with PKCE). A **confidential** client when a backend exchanges the code (a Next.js app: `@canopy-io/nextjs`, [references/nextjs-app.md](references/nextjs-app.md)); a **public** client, with no secret, for a single-page app with no backend (`@canopy-io/browser`, [references/spa.md](references/spa.md); in React, `@canopy-io/react`, [references/react.md](references/react.md); in Angular, `@canopy-io/angular`, [references/angular.md](references/angular.md)) or a phone app, in the system browser, never a web view (the mobile SDKs above).
   - **A phone app's sign-in inside the app:** the mobile SDK's embedded form (`CanopySignInView`, `CanopySignIn`) over its `CanopyDirectClient` with a **Native** publishable key, and its embedded account form for the person's security settings; never hand-built screens or hand-written Direct API calls. Hosted Login stays the recommended way ([references/choosing.md](references/choosing.md), "Phone apps").
   - Social sign-in (Google, GitHub, Microsoft, Apple, or an OpenID Connect provider) works on both: the Environment enables each provider in the Console, Hosted Login shows it as a button, and a Direct API app sends the browser to Canopy's start URL. Never build a provider's OAuth flow beside Canopy.
   - Passkey sign-in works on both too, where the Environment turns it on: Hosted Login shows **Sign in with a passkey**, and a Direct API app runs the browser ceremony against Canopy's `login/passkey/options` and `/verify`. The passkey is both factors. Never register or verify passkeys in the application beside Canopy.
2. **Where does the refresh token live?** Decided by the publishable key's type and by the domains involved:
   - browser app on the same site as Canopy: nothing to do;
   - browser app on its own domain: a **custom auth domain** (recommended), or a **backend proxy** (BFF) when DNS is out of reach;
   - native or mobile app on the Direct API: a **native** publishable key, which returns the refresh token in the response body. The mobile SDK keeps the session itself, through Hosted Login or `CanopyDirectClient`.

Then the authorization model: is the Environment **flat**, a **hierarchy**, or does it use **organizations**? That decides what node each check names. See [references/access-models.md](references/access-models.md).

**Plan.** Organizations, multi-factor authentication for end users, passkey sign-in and a third social provider in one Environment start on the Starter plan. On a Free Account, turning one on answers `403 plan_feature_unavailable` (a third provider, `409 plan_limit_exceeded`), and `data.required_plan` names the plan that lifts it: tell the user and stop, rather than building toward the feature. What is already on keeps working whatever the plan, and turning it off is always accepted.

## Rules that are never optional

1. **Verify every token; never decode one.** Use `TokenVerifier` (or `CanopyTokenGuard`). A decoded but unverified token is an open door.
2. **Name the issuer.** Every Environment is its own issuer: pass `environmentId`, or `issuer` on a custom auth domain or self-hosted instance (a self-hosted instance can instead set `CANOPY_BASE_URL` for the process). The verifier refuses to start with neither. When the backend reaches Canopy at a different address than the one its tokens name (a container on an internal hostname), pass `issuer` exactly as the token's `iss` reads and `jwksUri` at the address the backend can reach: a loopback address or a `*.localhost` name, since Canopy refuses any other hostname.
3. **Set `audience` to match the sign-in shape.** A Hosted Login access token's `aud` is your OAuth `client_id`; a Direct API token's is the Environment's id. Pass the one your app signs in with, or both as a list (`[clientId, environmentId]`) to accept both. The verifier refuses a token whose `aud` it was not told to check, so the wrong setting fails every request rather than letting one through. An outside app's tokens are signed with the same Environment keys as yours: the verifier refuses them whatever `audience` lists (`token.third_party_app_not_allowed`), and a hand-written one must refuse `app_kind: "third_party"` itself. Name only your own audience. The verifier accepts identity tokens only; add `allowedTypes` only for a backend that must accept Canopy's own administrator tokens. A machine client's `client_credentials` token (`type: "service"`) is admitted per route, never verifier-wide: `verify(token, { alsoAllow: ["service"] })`, or `@AllowServiceTokens()` in NestJS. Its `aud` names the API, so set `serviceAudience` to the audience the API answers to. An AI agent's own token (`type: "agent"`) and a token it obtained to act for a person (`type: "delegated"`) are admitted the same way, with `alsoAllow: ["agent", "delegated"]` or `@AllowAgentTokens()` and `@AllowDelegatedTokens()`; both name the Environment in `aud`, and `principalOf(claims)` gives the check its subject, the person and the agent together on a delegated token.
4. **Authorize locally.** Use `CanopyGuard` or `LocalAuthorizer`, which answer from cached grant roots and the hierarchy. Do not call `canopy.permissions.evaluate` on every request; keep it for the rare decision that must have no staleness.
5. **Fail closed, and keep the failures apart.** `403` means denied. `503` means Canopy could not be reached and nothing was decided: never turn it into a `403`, and never into an allow. `500` means the integration is broken (bad API key, missing scope). Outside NestJS, `tokenErrorStatus` and `authorizationErrorStatus` give the status for a failed verification or check.
6. **Never send an API key to a browser.** `cnpy_…` keys and the OAuth client secret stay on the server. `pk_…` publishable keys and the `client_id` are public.
7. **Never authorize from the ID token**, never parse the refresh token, and never replay an old refresh token: through the Direct API and Hosted Login alike, a replay ends the session that token belongs to (every token descended from the same sign-in), and the person signs in again on that device. Overwrite the stored refresh token on every refresh. One case is forgiven: requests that refresh with the same token within 30 seconds of each other, as a server-rendered page's or a backend proxy's do, are all answered with the same new refresh token, so a backend needs no lock for them.
8. **Verify webhook signatures over the raw body** with `verifyWebhookSignature`, never a hand-written check, then pass the delivery to `authorizer.applyEvent` so a revocation does not wait out the cache. See [references/node.md](references/node.md).
9. **Do not log token values**, and do not invent password rules: read `password_policy` from `GET /v1/identity/auth/config`.
10. **Take organization and node context from a verified token or your own data**, never from a header or body the caller controls.
11. **Bind a redirect sign-in's `state` to the browser that started it.** For a social or SSO sign-in through the Direct API, keep the `state` in an httpOnly cookie (or that browser's own session) and compare on return; a server-side list of pending states lets an attacker sign someone else in as themselves.
12. **Front-end permission checks decide what renders, never what is allowed.** `checkPermission`, `usePermission`, `<Can>`, `CanopyPermissions` and `*canopyCan` hide controls, as do the mobile SDKs' `checkPermission` and Flutter's `CanopyCan`; the backend still verifies the token and authorizes every request.

## Where to go next

- NestJS application: [references/nestjs.md](references/nestjs.md)
- Next.js App Router app with a server: [references/nextjs-app.md](references/nextjs-app.md)
- Any other Node backend (Express, Fastify, Hono): [references/node.md](references/node.md) and [references/express.md](references/express.md)
- Single-page app with no backend: [references/spa.md](references/spa.md)
- React single-page app with no backend: [references/react.md](references/react.md), after [references/spa.md](references/spa.md)'s setup
- Angular single-page app with no backend: [references/angular.md](references/angular.md), after [references/spa.md](references/spa.md)'s setup
- iOS app: [references/ios.md](references/ios.md)
- Android app: [references/android.md](references/android.md)
- Flutter app: [references/flutter.md](references/flutter.md)
- Which SDK for a phone app, Hosted Login or the embedded form, or one none of them covers: [references/choosing.md](references/choosing.md), "Phone apps"
- Sign-in inside an iOS, Android or Flutter app (the embedded sign-in and account forms): the platform's reference above, "Sign-in inside the app: the embedded forms"
- The embedded sign-in or account form: [references/choosing.md](references/choosing.md), then the framework's reference above
- Flat, hierarchy or organizations: [references/access-models.md](references/access-models.md)
- Asking people your own questions at sign-up, or deciding between a sign-up field and `metadata`: [references/choosing.md](references/choosing.md), "A sign-up field or `metadata`"
- Building an AI agent, giving one a credential, or letting one act for a person: [references/choosing.md](references/choosing.md), "Which credential an agent holds", then [references/node.md](references/node.md), "AI agents"
- Signing the customer's people in to another company's app (OpenID Connect, SAML, or provisioning its accounts over SCIM): [references/choosing.md](references/choosing.md), "Signing your people in to another company's app"
- Branding the hosted pages and emails, per Environment or per app: [references/node.md](references/node.md), "Branding the hosted pages"
- Reviewing existing code: [references/mistakes.md](references/mistakes.md)

## Looking things up

- **Docs MCP server**, no sign-in: `https://canopy-io.com/mcp`. Tools find the page for a task, search the API reference and explain a capability. Prefer it over guessing a route or a setting's location.
- **Full reference as text:** `https://canopy-io.com/llms-full.txt`.
- **API reference:** `https://canopy-io.com/docs/api-reference`; the OpenAPI document is `https://canopy-io.com/openapi/api.json`.
- **Package READMEs:** `@canopy-io/node`, `@canopy-io/nestjs`, `@canopy-io/browser`, `@canopy-io/react`, `@canopy-io/angular` and `@canopy-io/nextjs` on npm; `canopy-ios` and `canopy-android` on GitHub; `canopy_flutter` on pub.dev.

Never guess an endpoint path, a claim name or an error code. Look it up, or ask the user.

## How this skill is checked

Every TypeScript block in the references compiles against the published SDK packages (`npm run check:skill` in `canopy-identity/canopy-plugins`), and every Swift, Kotlin and Dart block against the released mobile SDKs (`npm run check:skill:mobile`), and the Canopy repository assembles the blocks of `nestjs.md`, `express.md` and `node.md` into running applications against a live Canopy on every pull request and release, asserting the statuses they claim. A block that stops being true fails there before it ships.
