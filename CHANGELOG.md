# Changelog

## 0.14.1

The skill follows the Developer Console's **Register OAuth Client** dialog, which now takes **Post-logout redirect URLs** and **Scopes**. `references/ios.md`, `android.md` and `flutter.md` register a phone app's public client in one step: the redirect address, the sign-out address under **Post-logout redirect URLs**, and each scope the app asks for ticked under **Scopes**, with `invalid_scope` named as what a missing scope costs; **Edit client** is where they change later, and the API call that registers the same client names `scopes`. `spa.md`, `react.md` and `angular.md` say the `permissions` scope is ticked in the **Register OAuth Client** or **Edit OAuth Client** dialog. The skill's code compiles against `@canopy-io/node` 0.29.1, `@canopy-io/nestjs` 0.10.1, `@canopy-io/browser` 0.7.2, `@canopy-io/nextjs` 0.3.2, `@canopy-io/react` and `@canopy-io/angular` 0.3.1, and `canopy-ios` 0.2.2 and `canopy_flutter` 0.2.1, which read a refusal's description without a `+` for every space.

## 0.14.0

The skill teaches phone apps. Three new references, `references/ios.md`, `android.md` and `flutter.md`, take an iOS, Android or Flutter app through Hosted Login in the system browser as a public OAuth client with Canopy's SDK for the platform: registering the public client with its private-use scheme redirect address and its sign-out address under **Post-logout redirect URLs**, installing at an exact version, the `canopyRedirectScheme` manifest placeholder and compileSdk 37 on Android and Swift Package Manager on iOS for Flutter, one `CanopyClient` for the app's life, `restoreSession()` at launch and following `changes()`, `signIn()` with its options, `getAccessToken()` on every call to the app's API, permission checks answered from the token or batched to the API within 8 milliseconds and held until the token changes, one `checkPermissions` call for a lazy list, organizations by `listOrganizations()` and switching by signing in again, `onSessionEnd`, `signOut()` ending Canopy's session too, the errors each SDK throws and that a closed browser is not one to show, and in Flutter `CanopyScope`, `CanopySignedIn`, `CanopySignedOut` and `CanopyCan`. `SKILL.md` is chosen for a project importing `Canopy` in Swift, `com.canopyio` in Kotlin or `canopy_flutter` in Dart, and lists the three SDKs; `choosing.md` says which SDK serves which app, what an app none of them covers does, and when the Direct API with a native key fits instead; `mistakes.md` names signing in inside an embedded web view, signing out only on the device, tokens copied out of the SDK, a closed sign-in shown as an error, a phone app's permission check as the only check, and a lazy list that checks each row on its own. Every Swift, Kotlin and Dart block compiles against the released SDKs pinned in `mobile-pins.json`, `canopy-ios` 0.2.1, `com.canopy-io:canopy-android` 0.2.0 and `canopy_flutter` 0.2.0 (`npm run check:skill:mobile`, run in CI), and every SDK version the skill names must be the pinned one. `spa.md`, `react.md` and `angular.md` name the issuer on Canopy's API host, `https://auth.canopy-io.com/environments/<environment_id>`, where they named the site's host, which serves no discovery document.

## 0.13.1

The plugin's author, the marketplace's owner and the licence's copyright holder are named Canopy IO. Nothing in the skills or commands changes.

## 0.13.0

The skill teaches an organization's refusal of staff as a permission rule. Inside an organization that refuses staff, only a grant at the organization or beneath it counts, for everyone, members included: `references/access-models.md` names it as the exception to a root grant's reach, with the refusal it answers (`staff_entry_refused` with `organization_id` locally, `403 authorization.denied` with `STAFF_ENTRY_REFUSED` from the API), and says to show it rather than retry or work around it. `node.md` gives the whole decision, `{ allowed, reason, deny_id, organization_id }`, with `deny_id` naming the deny that refused, the reasons `staff_entry_refused` and `acting_client_not_granted`, the guard's own refusals the hooks hear (`identity_missing`, `org_missing`, `identity_unknown`), `excludedRoots` cutting out refusing organizations, `holdsAnywhereUnder` inside one, `applyEvent` on `organization.staff_entry.changed`, and the 0.29.0 floor below which staff fail closed with `authorizer.model_version_unknown`. `nestjs.md` lists every `403` the guard gives and the reason each reaches `onDecision` / `onDenied` with, the model-version `500`, the refusal on `scope: "org"` routes, and a section for a node stored on a database row: inject `CANOPY_AUTHORIZER`, call `evaluate` after loading the row, and map an undecided check with `authorizationErrorStatus`. `mistakes.md` names a staff refusal treated as a bug, and `mistakes.md` and `express.md` name `authorizationErrorStatus` where they named a `statusFor` function the skill does not have. The skill's code compiles against `@canopy-io/node` 0.29.0, `@canopy-io/nestjs` 0.10.0, `@canopy-io/browser` 0.7.1, `@canopy-io/nextjs` 0.3.1, and `@canopy-io/react` and `@canopy-io/angular` 0.3.0.

## 0.12.0

The skill follows the embedded forms' release. The embedded sign-in form is on its own import path in every package (`mountSignIn` from `@canopy-io/browser/sign-in-form`, `<SignInForm>` from `@canopy-io/react/sign-in-form` and `@canopy-io/nextjs/sign-in-form`, `CanopySignInFormComponent` from `@canopy-io/angular/sign-in-form`), and `SKILL.md`, `references/choosing.md`, `react.md`, `angular.md` and `nextjs-app.md` import it from there. The skill teaches the embedded account form (`mountAccount`, `<AccountForm>`, `<canopy-account-form>`, and `accountFormProps()` in Next.js): `choosing.md` says when to use it beside the sign-in form, that it serves only a Direct API session while a Hosted Login app links to the hosted security page, its setup, and the Direct API client's account and step-up methods for an app that must draw its own screens; `react.md`, `angular.md` and `nextjs-app.md` each show it on an account route with its session-ended callback. The sign-in form's `organization` option and its emailed-link and invitation pages (**Auth email links land on**, with the form on `/verify-email`, `/reset-password` and `/accept-invite`) are in `choosing.md` and each framework reference. `nextjs-app.md` awaits `signInFormProps()`, explains `trustedProxyHops` and `clientAddress` and that only Canopy refusing the refresh token ends a session, and adds an upgrade section for the move, the async props and the renamed `__Host-` cookies that sign everyone in once more. `choosing.md` says a social account link comes back with `link_code` and `state`, claimed with `POST /v1/identity/auth/social-links/complete`. `mistakes.md` names account screens built by hand, the account form for a Hosted Login session or behind a Hosted Login guard, its end of session left unhandled, `start()` before it mounts, and emailed links sent to the app before its pages exist. The skill's code compiles against `@canopy-io/browser` 0.7.0, `@canopy-io/react`, `@canopy-io/angular` and `@canopy-io/nextjs` 0.3.0, `@canopy-io/node` 0.28.1 and `@canopy-io/nestjs` 0.9.7.

## 0.11.0

The skills name Canopy's plan gates. Organizations, multi-factor authentication for end users, passkey sign-in and a third social provider in one Environment start on the Starter plan. `SKILL.md`, `references/choosing.md`, `access-models.md` and `node.md`, and the `canopy-admin` skill, say so where each feature is chosen or turned on: a Free Account is refused with `403 plan_feature_unavailable` or `409 plan_limit_exceeded`, `data.required_plan` names the plan that lifts it, and the assistant tells the user and stops. What is already on keeps working whatever the plan, and turning it off is always accepted. `mistakes.md` names working around a plan refusal, and says an end user's `403 auth.not_available` names no plan on purpose. `node.md` says a check that requires `mfa` in `amr` refuses everyone on a Free Account that never had a second-factor requirement or passkey sign-in. `choosing.md` teaches the two uses of a passkey added from a signed-in session: `use: "sign_in"` for one to sign in with, which is not a second factor, and the default, `second_factor`. The skill's code compiles against `@canopy-io/node` 0.28.0, `@canopy-io/nestjs` 0.9.7 and `@canopy-io/nextjs` 0.2.1.

## 0.10.0

The skill teaches the embedded sign-in form (`@canopy-io/browser` 0.6.0, `@canopy-io/react`, `@canopy-io/angular` and `@canopy-io/nextjs` 0.2.0). `SKILL.md` and a new section in `references/choosing.md` send a Direct API app to the form the SDK draws rather than building its screens, with its setup: a web publishable key, the page on the Direct API's own site, its origin and return URL, and CAPTCHA. `references/react.md`, `angular.md` and `nextjs-app.md` each show the form, and say where its session is read and that the Hosted Login provider must not wrap its page. `mistakes.md` names the form behind the Hosted Login provider, the form swapped out on the session (which hides the recovery codes), and the Direct API on another site, and offers the form where a page is built only for the product's look.

## 0.9.2

A Direct API access token now names its Environment's id as `aud`, so a verifier that leaves `audience` out refuses it. Rule 3 in `SKILL.md`, `references/node.md`, `express.md`, `nestjs.md` and `mistakes.md` now say a Hosted Login token names the OAuth `client_id`, a Direct API token the Environment's id, and that a backend accepting both lists both (`[clientId, environmentId]`). Every verifier block names an audience, including the machine-client and delegated blocks, which also verify a person's token. Rule 7 and `mistakes.md` say the 30-second refresh forgiveness also covers a backend proxy. The skill's code compiles against `@canopy-io/node` 0.27.0, `@canopy-io/nestjs` 0.9.6, `@canopy-io/browser` 0.6.0, `@canopy-io/react` 0.2.0, `@canopy-io/angular` 0.2.0 and `@canopy-io/nextjs` 0.2.0.

## 0.9.1

The skill follows the Developer Console's new layout. Token lifetimes, custom claims and the issuer and signing keys are on **Tokens & Keys**, beside **Authentication**, and an Environment's **Allowed web origins** are on **Authentication → Allowed URLs**. `references/spa.md`, `node.md`, `nestjs.md` and `choosing.md` send a developer there. The skill's code compiles against `@canopy-io/node` 0.26.2.

## 0.9.0

The skill follows `@canopy-io/nextjs` 0.1.0. A new reference, `references/nextjs-app.md`, teaches a Next.js App Router app with a server to sign in there as a confidential client: the server-only environment variables, `canopyProxy` in `proxy.ts` (or `middleware.ts` with `runtime: "nodejs"` on 15.5) with `protect`, `auth()` and `can()` in server components and server actions (authorizing every action, not only the page), `accessToken` for the app's own API, and `clientSession` with `CanopySessionProvider` for client components. `SKILL.md` routes a Next.js app there and lists the package, `choosing.md` and `react.md` point a Next.js app with a server to it, and `mistakes.md` names signing in from the browser in such an app. Rule 7 and `mistakes.md` now say a confidential client's requests that refresh together within 30 seconds are all answered with the same refresh token, so a backend needs no lock for them. The skill's code compiles against `@canopy-io/nextjs` 0.1.0 and Next.js 16.

## 0.8.0

The skill follows `@canopy-io/angular` 0.1.0. A new reference, `references/angular.md`, teaches an Angular single-page app `provideCanopy` with `apiOrigins` and `canopyAuthInterceptor`, `canopyAuthGuard` on private routes, the `CanopyAuth` signals with `*canopySignedIn` and `*canopySignedOut`, `*canopyCan` and `CanopyPermissions.can()` for what renders, and `organizationList()` with `switchOrganization()` for a switcher. `SKILL.md`, `spa.md`, `choosing.md` and `mistakes.md` name the Angular package beside the React one. The skill's code compiles against `@canopy-io/angular` 0.1.0 and Angular 21.

## 0.7.0

The skill follows `@canopy-io/react` 0.1.0 and `@canopy-io/browser` 0.5.0. A new reference, `references/react.md`, teaches a React single-page app the provider, the hooks and the components: `<CanopyProvider>` with the router's navigate as `onRedirectCallback`, `useAuth`, `useUser`, `useAccessToken` on every call to the API, `<Can>` and `usePermission` for what renders, and `useOrganization` with `useOrganizationList` for an organization switcher. `references/spa.md` adds `listOrganizations()`. `SKILL.md` gains a rule and `choosing.md` a section: front-end permission checks decide what renders and never replace the backend's check, and `mistakes.md` names the two ways to get that wrong. Both references now say the `permissions` scope works only on a client registered with it (a client with the default scopes refuses it with `invalid_scope`, and every sign-in fails), and `mistakes.md` names it. `check:skill` now compiles ```tsx blocks too, and the skill's code compiles against `@canopy-io/react` 0.1.0.

## 0.6.0

The skill follows `@canopy-io/browser` 0.4.0. `references/spa.md` teaches the permission checks a single-page app makes to decide what a page shows: ask for the `permissions` scope, `checkPermission` and `checkPermissions` (answered from the token where it can say, one request per tick otherwise, held until the token changes), `getPermissionState` and `listPermissions`, and never to re-check on a timer or add a cache of its own. It also covers `start({ resume: false })` for public pages, a resume coming back to the page it left, and `subscribe` with `getSnapshot` for a framework to render from. Its code compiles against `@canopy-io/browser` 0.4.0.

## 0.5.0

The skill follows `@canopy-io/node` 0.26.0, whose `LocalAuthorizer` revalidates a subject's grants with their `ETag` instead of re-reading them. `references/node.md` and `references/nestjs.md` say a refresh Canopy answers `304` costs one small request, so the 60-second default stays and the cache time is never raised to save calls.

## 0.4.0

The branding skill and `/canopy:brand-from-site` now set the logo, favicon and pictures. Canopy's image fields take only an image uploaded to Canopy, so the skill uploads each one from its public address with `ApiBrandingController_uploadImage`, puts the address Canopy answers in the field, and previews it before saving. It knows each kind's limits and says a refusal's reason. An image with no public address (an inline SVG logo, a local file, a screenshot) is left for the user to upload in the Console.

## 0.3.0

A new skill, `canopy-branding`, and a command, `/canopy:brand-from-site <url, folder or screenshots>`, make Canopy's hosted pages look like a website or a design: Claude reads the design, maps it to the branding settings first and to the published `--hp-*` tokens only where no setting reaches, previews the sign-in page and opens it for you, and saves only on your word. `references/hosted-css.md` lists every published token, class and page name.

`check:account-tools` (formerly `check:admin-tools`) now checks every account MCP tool any skill or command names, and `check:hosted-css` keeps the branding skill's CSS reference in step with the tokens and classes Canopy publishes, both ways.

## 0.2.0

Installing the plugin connects Canopy's two MCP servers: the account server (`canopy`, `https://auth.canopy-io.com/mcp/v1`), which signs you in through your browser on first use and acts as you in the Environment you approve, and the docs server (`canopy-docs`, `https://canopy-io.com/mcp`).

A new skill, `canopy-admin`, teaches Claude to administer an Account through the account server: picking the tool at the level the request means (Account, Environment or organization), the parameters to get right, doing a job in the fewest calls, and previewing a change before it removes or replaces something.

## 0.1.1

The custom claims overflow fallback no longer leads an app to need an API key to start. `references/mistakes.md` and `references/node.md` say the read from the API is for an app that already holds a key: create the client only when `CANOPY_API_KEY` is set, never require it at startup, and without one treat an overflowed claim as not set.

## 0.1.0

The Canopy plugin moves to its own repository, `canopy-identity/canopy-plugins`, and its marketplace is named `canopy`. Install it with:

```
/plugin marketplace add canopy-identity/canopy-plugins
/plugin install canopy@canopy
```

The plugin holds the integration skill it held before: choosing a sign-in shape, verifying tokens, authorizing with `@canopy-io/nestjs`, `@canopy-io/node` or `@canopy-io/browser`, the access models, webhooks, and the mistakes to avoid. Its code compiles against `@canopy-io/node` 0.25.1, `@canopy-io/nestjs` 0.9.4 and `@canopy-io/browser` 0.3.0.
