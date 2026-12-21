# Choosing a sign-in shape

Two independent choices: who renders the sign-in screen, and where the refresh token lives. Settle both with the user before writing code.

## Who renders the sign-in screen

### Direct API

The application renders its own form and calls Canopy's identity endpoints. The publishable key (`pk_…`) goes in the JSON body, never a header.

- A browser calling these endpoints directly must run on a site the Environment lists under its own **Allowed web origins**; any other site, including one another Environment lists, is refused with `403 auth.origin_not_allowed`. A request with no `Origin` (a backend, a mobile app) is not judged. So a backend calling these endpoints for its browser sends no `Origin` of its own: never copy the browser's header onto the call. Forward it only together with the Environment's secret API key.

- Sign in: `POST /v1/identity/auth/login` with `{ publishable_key, email, password }`. The response is a `{ data }` envelope holding `access_token`, `expires_in` (900 seconds by default) and the `identity`. There is no ID token. Two answers carry no `access_token`: `requires_mfa_challenge: true` (a second factor is due), and `requires_profile_completion: true`, a sign-in held because the person owes an answer to a required sign-up field ("A form of your own" below).
- Refresh, sign out, account management and organization switching are also under `/v1/identity/auth/*`.
- Email one-time codes (`/login/email-otp/start` and `/verify`), passkey sign-in (`/login/passkey/options` and `/verify`) and self-signup (`/register`) exist but are off until the Environment turns them on.
- Sign-up asks the Environment's **sign-up fields**, read from `signup_fields` on `GET /v1/identity/auth/config`: `email` and `password` always, `first_name` and `last_name` only where the list holds them, and the Environment's own fields, by key. `/register` and `/accept-invite` take the names top-level and the answers to its own fields in `profile` (`{ "profile": { "company": "Northwind", "terms": true } }`). A name or key the list does not ask, and a wrong or missing answer, is refused all at once with `400 auth.signup_fields_invalid`, every refused field in `error.data.fields` (`not_asked` for a name the list does not hold).
- Passkey sign-in, a second factor the Environment requires and a third social provider in one Environment need the Starter plan or above. On Free, turning one on answers `403 plan_feature_unavailable` (the provider, `409 plan_limit_exceeded`), whose `data.required_plan` names the plan: tell the user and stop.
- Read sign-in options and the password policy from `GET /v1/identity/auth/config?publishable_key=…` rather than hard-coding them (the key goes in the query string, never a header; without one the call answers `400 auth.publishable_key_required`): `password_login_enabled`, `email_otp_login_enabled`, `passkey_login_enabled`, `social_providers`, and `sso_login_enabled` (an end-user SSO connection is bound, so an email can lead to a provider). With password and email codes off and no SSO, an email leads nowhere: show only the passkey and provider buttons.
- SSO from a Direct API app: `POST /v1/identity/auth/sso/resolve`, send the browser to the returned start URL, and exchange the `sso_token` it comes back with at `POST /v1/identity/auth/sso/authenticate`. A token that is invalid, already used or for another Environment answers `401 auth.sso_token_invalid`: start the sign-in again.
- The signed-in person's profile is `GET /v1/identity/auth/me`. `has_password` tells you which proof a step-up takes for someone with no second factor. When `email_managed_by_sso` is true the identity provider owns the address, so leave out any way to change it. `profile` holds the person's answers to the sign-up fields they may see, by key; `PATCH /v1/identity/auth/me` changes the names and answers, with the profile's `version` as `If-Match`, and refuses a field whose `person_can_edit` is false (`not_editable`).
- CAPTCHA on a Direct API form, where the Environment requires it: load `<api origin>/auth/static/canopy-captcha.js`, render `<canopy-captcha publishable-key="pk_…" flow="login" api-base="<api origin>">`, and send `el.token` as `captcha_token` on the login or register call (`@canopy-io/browser` exports the element's types as `CanopyCaptchaElement`). No token answers `auth.captcha_required`, a bad one `auth.captcha_failed`. A token is accepted once, so call `el.reset()` after a refused attempt. The widget's two reads answer any origin; a page with a strict Content-Security-Policy must allow the API origin in `script-src` and `connect-src`, and `worker-src blob:`.
- Social sign-in from a Direct API app: the enabled providers are `social_providers` on `GET /v1/identity/auth/config` (each with a `slug`, its `kind` and a `display_name`), so the page shows exactly those buttons. A button sends the browser to `GET /v1/identity/auth/social/<slug>/start` with `publishable_key`, `return_url` and a random `state`; `return_url` must match one of the Environment's **Redirect URLs** exactly. Keep the `state` in the browser that started the sign-in (an httpOnly cookie, or that browser's own session), never only in a server-side list of pending states. The browser comes back with `sso_token` and your `state`, or `error` and your `state`: compare `state` with the one that browser holds, refuse a mismatch or a browser that holds none, then exchange the token at `POST /v1/identity/auth/sso/authenticate` as after SSO. The session's `amr` is `["fed", "google"]`, or `["fed", "oidc:<name>"]` for a custom provider.
- Passkey sign-in from a Direct API app, where `passkey_login_enabled` is on: `POST /v1/identity/auth/login/passkey/options` with `{ publishable_key }` answers `{ data: { passkey_token, options } }`. In the browser, pass `options` to `startAuthentication({ optionsJSON: options })` from `@simplewebauthn/browser` (or to `navigator.credentials.get()`), then send `POST /v1/identity/auth/login/passkey/verify` with `{ publishable_key, passkey_token, response }`, `response` being the credential's JSON. The answer is the same `{ data }` session as password login (`access_token`, `expires_in`, `identity`), and its `amr` is `["hwk", "mfa"]`: the passkey is both factors, so no MFA challenge follows. There is no email first: the browser offers the passkeys it holds for the page's domain, and the one chosen names the identity. Give the email field `autocomplete="username webauthn"` and also start a ceremony with `useBrowserAutofill: true` as the page loads, so the passkeys appear in the field's suggestions. The passkey is one the person added from a signed-in session with `POST /v1/identity/auth/mfa/webauthn/enroll/options` (no separate registration): `use: "sign_in"` adds a passkey to sign in with, which is not a second factor, so a password sign-in by that person is not followed by a second step; the default, `second_factor`, adds a second factor, asked for after a password. Either one signs in alone here, and it must be bound to the relying party the page runs under: on your own domain, the Environment's `webauthn_rp_id` and `webauthn_origins`. Each `passkey_token` is good for one verify within five minutes. A backend that relays the two calls sends no `Origin` header: the page's origin is checked inside the signed `response`, against `webauthn_origins`.
- Linked providers on an account screen: `GET /v1/identity/auth/social-links` lists the identity's linked accounts. `POST /v1/identity/auth/social-links/<slug>/start` with `{ return_url, state, current_password }` answers `{ authorization_url }` for the browser. Nothing is linked yet: the provider sends the browser back to `return_url` with a single-use `link_code` (or `error`) and your `state`; compare `state` with the one that browser holds, then claim the code for the signed-in person with `POST /v1/identity/auth/social-links/complete` and `{ link_code }`. `@canopy-io/browser`'s Direct API client does all of this: `linkSocialAccount()` sends the browser out, and `start()` on the return page checks `state` and claims the code, answering `{ status: "linked", provider }` or `{ status: "error", error }`. `DELETE /v1/identity/auth/social-links/<id>` unlinks one. Both re-verify the person: the current password when the identity has one, plus `x-mfa-step-up-token` from `POST /v1/identity/auth/mfa/step-up` when it has a second factor or no password (an identity with neither gets a code by `POST /v1/identity/auth/mfa/step-up/email`).

### The embedded sign-in form

The SDK draws the Direct API sign-in for you: the hosted pages' screens (sign in, sign up, email verification, password reset, the second-factor challenge and setup, recovery codes, finishing a profile), in the Environment's branding, words and languages, with only the sign-in methods it has on. Sign-up and accepting an invitation ask the Environment's sign-up fields, and a sign-in held for a required answer shows **Finish your profile** (screen `finish-profile`) before `onSignedIn`; there is nothing to configure. Prefer it to calling every route above by hand.

- The form is on its own import path in every package; the main entries do not export it. Plain JavaScript: `mountSignIn(element, { client })` from `@canopy-io/browser/sign-in-form`, with `client` from `createCanopyDirectClient({ publishableKey, baseUrl })` (from `@canopy-io/browser`). React: `<SignInForm client={direct} />` from `@canopy-io/react/sign-in-form` ([react.md](react.md)). Angular: `<canopy-sign-in-form [client]="direct" />` (`CanopySignInFormComponent`) from `@canopy-io/angular/sign-in-form` ([angular.md](angular.md)). Next.js: `<SignInForm {...await signInFormProps()} />`, the component from `@canopy-io/nextjs/sign-in-form` and `signInFormProps()` from `@canopy-io/nextjs`, with the session kept on the server ([nextjs-app.md](nextjs-app.md)).
- Set up (a web page; a phone app takes a **Native** key and its SDK's form, "Phone apps" below): a **Web** publishable key; the page's origin in **Allowed web origins**; the page that holds the form in **Redirect URLs** when social or SSO sign-in is on; and, outside Next.js, `baseUrl` on the page's own site (a custom auth domain or a same-site proxy), since the session's refresh cookie is dropped by a browser from any other site. Where the Environment requires CAPTCHA, load `<canopy-captcha>`'s script on that page.
- The form does not navigate after a sign-in: `onSignedIn` (or `(signedIn)`) decides what follows. Its step carries no recovery codes (`recoveryCodes` is `null`): the form shows them itself. Call the Direct API client's `start()` once per page load, after the form is mounted, to restore a session.
- Emailed links: verification, password-reset and invitation emails open Canopy's hosted pages unless the Environment's **Auth email links land on** (**Tenant → Authentication**, the **Allowed URLs** tab) is the app's origin. Then they link to `/verify-email`, `/reset-password` and `/accept-invite` on that origin, each with `?token=`, and the form answers a page whose path ends in one of the three: render it on all three routes (public, not behind a sign-in guard) before that setting is changed. The form checks a verification or reset link as it opens, and on `/accept-invite` draws the hosted invitation screens; accepting opens no session, and leads to the sign-in screen with the address filled in, so `onSignedIn` is called only after that sign-in.
- `organization` (an organization's id; a prop in React and Next.js, an input in Angular) signs straight into that organization, on every way in that takes one. Without it, the form still offers only the ways in the typed address's organization allows, and goes straight to single sign-on where that is the only one. Where passkey sign-in is on, the email field offers the person's passkeys. The app builds nothing for either.
- The React provider and hooks, and Angular's `provideCanopy`, signals, guard and interceptor, read a Hosted Login session. An app that signs in only through the form reads its session from the Direct API client (`getSnapshot`, `subscribe`, `getAccessToken`), and its backend verifies the token with the Environment's id as `audience`.

### The embedded account form

The SDK also draws the hosted security page inside the app's own page, for the person signed in through the Direct API: profile (the name and the person's answers to the sign-up fields they may see, saved together), changing or setting the password, changing the email (confirmed by a code sent to the new address), where they are signed in and signing out everywhere, trusted devices, second factors, passkeys to sign in with, recovery codes, linked social accounts, and "Verify it's you" before each change that needs it. It shows only what the person may do. Prefer it to building account screens.

- Plain JavaScript: `mountAccount(element, { client, onSessionEnded })` from `@canopy-io/browser/account-form`. React: `<AccountForm>` from `@canopy-io/react/account-form` ([react.md](react.md)). Angular: `<canopy-account-form>` (`CanopyAccountFormComponent`) from `@canopy-io/angular/account-form` ([angular.md](angular.md)). Next.js: `<AccountForm {...await accountFormProps()} />`, the component from `@canopy-io/nextjs/account-form` and `accountFormProps()` from `@canopy-io/nextjs` ([nextjs-app.md](nextjs-app.md)).
- It serves only a session a Direct API sign-in opened (the embedded sign-in form or the app's own Direct API screens), on the same Direct API client. An app that signs in with Hosted Login links to Canopy's hosted security page instead: a passkey or security key added through the form is bound to the app's domain, which the hosted pages cannot use.
- Set up: the sign-in form's setup; the page that holds it in **Redirect URLs** to offer linking social accounts; and, to offer security keys and passkeys, the app's domain as the Environment's passkey relying party (**Tenant → Authentication → Multi-Factor Auth**).
- It does not navigate. With no session, or once the session ends (**Sign out everywhere else** with **Sign out this device too** included), it says so with no sign-in button of its own and calls `onSessionEnded` (`(sessionEnded)` in Angular): send the person to sign in from there.
- It calls the client's shared `start()` itself, which also finishes a social account link the page came back from. If the app calls `start()` on that page too, mount the form first, or the link is claimed but the form opens without saying whether it was made.
- An app that must draw its own account screens uses the Direct API client's account methods rather than calling the routes by hand: `getSecurity()` (what the screen may offer, and the step-up proofs in the order to offer them), `getProfile` and `updateProfile` (with the profile's `version`), `changePassword`, `setPassword`, `requestEmailChange` and `confirmEmailChange`, `listSessions`, `revokeSession`, `revokeOtherSessions` and `revokeAllSessions`, `startTotpEnrollment` then `verifyTotpEnrollment`, `addSecurityKey`, `addSignInPasskey`, `removeMfaFactor`, `regenerateRecoveryCodes`, `listTrustedDevices`, and `listLinkedAccounts`, `linkSocialAccount`, `unlinkSocialAccount`. A change that needs re-verification takes a `stepUpWith…` call first (`stepUpWithTotp`, `stepUpWithPasskey`, `stepUpWithPassword`, `stepUpWithRecoveryCode`, `stepUpWithEmailCode` after `sendStepUpEmailCode`). The client holds that proof in memory only, never in storage, sends it only on the calls that read it, and drops it on expiry or when the session ends; `clearStepUp()` drops it when the change is done.

### A form of your own

An app that draws its own sign-in screens uses the Direct API client (`createCanopyDirectClient`) rather than the routes. Every sign-in method answers a `SignInStep`, and a `switch` over its `status` needs a branch for each: `profile-completion-required` is a sign-in whose every factor cleared but whose person owes an answer to a required sign-up field. No session exists until `completeProfile` sends the answers.

```ts
import {
  createCanopyDirectClient,
  signupFieldProblems,
  type SignInStep,
  type SignupAnswers,
  type SignupField,
} from "@canopy-io/browser";

declare function askFields(fields: SignupField[]): Promise<{
  firstName?: string;
  lastName?: string;
  profile: SignupAnswers;
}>;
declare function showFieldErrors(
  problems: ReturnType<typeof signupFieldProblems>,
): void;
declare function showChallenge(step: SignInStep): void;

const direct = createCanopyDirectClient({
  publishableKey: "pk_…",
  baseUrl: "https://auth.example.com",
});

export async function next(step: SignInStep): Promise<void> {
  switch (step.status) {
    case "signed-in":
      location.assign("/");
      return;
    case "mfa-required":
    case "mfa-enrollment-required":
    case "verify-email":
      showChallenge(step);
      return;
    case "profile-completion-required": {
      // Only the fields owed, in the Environment's order. Show
      // step.recoveryCodes first when they are not null: they come only now.
      const answers = await askFields(step.fields);

      try {
        await next(
          await direct.completeProfile({
            completionToken: step.completionToken,
            ...answers,
          }),
        );
      } catch (error) {
        // 400 auth.signup_fields_invalid keeps the sign-in held: show every
        // refused field and send again with the same token.
        showFieldErrors(signupFieldProblems(error));
      }

      return;
    }
  }
}

export async function signIn(email: string, password: string) {
  await next(await direct.signInWithPassword({ email, password }));
}
```

- `step.fields` and `signup_fields` on `getConfig()` are `SignupField`s: a built-in one (`type: "built_in"`, `key` `first_name`, `last_name`, `email` or `password`) or a `CustomSignupField` with its `type` (`short_text`, `long_text`, `number`, `dropdown`, `checkbox`), `label`, `help_text`, `choices`, `max_length`, `min`, `max` and `pattern`. A checkbox's `label` may hold a link written `[words](https://address)`.
- `signUp` and `acceptInvitation` take `firstName` and `lastName` only where the list holds them, and `profile`. Show a sentence of your own for each `code` in `signupFieldProblems(error)` (`required`, `not_asked`, `too_long`, `not_a_choice` and the rest); `message` is for a log.
- The held sign-in lasts ten minutes and finishes once: `401 auth.profile_completion_invalid` means the person signs in again. A refresh is never held.
- `getProfile()` returns the person's answers in `profile`; `updateProfile({ firstName, lastName, profile, version })` changes them, `null` taking an optional answer away.

### Hosted Login (OAuth 2.0 and OIDC)

Canopy renders sign-in, MFA and SSO. The application is an OAuth client, of one of two types chosen at registration and never changed:

- **Confidential** (the default): a backend holds the client secret and exchanges the code. Use it whenever the app has a server, including a single-page app with a backend for frontend.
- **Public**: a single-page app with no backend, or a mobile or desktop app. No secret: it sends its `client_id` alone (`token_endpoint_auth_method: none`), and PKCE binds the code to the browser. It may hold only the `authorization_code` and `refresh_token` grants. Its session ends a fixed time after sign-in (30 days by default) however often it refreshes. A browser app uses `@canopy-io/browser` ([spa.md](spa.md)), or `@canopy-io/react` in React ([react.md](react.md)) or `@canopy-io/angular` in Angular ([angular.md](angular.md)), and adds its origin to that Environment's own **Allowed web origins** (a public client calling `/oauth/token` from any other site is refused with `403 access_denied`); a native app opens the system browser and registers a custom-scheme (`com.example.app:/callback`) or loopback redirect URI. A phone app uses Canopy's SDK for its platform ("Phone apps" below).

For either:

- A Next.js app with a server is a confidential client through `@canopy-io/nextjs` ([nextjs-app.md](nextjs-app.md)): the proxy runs the whole round trip, and the session never reaches browser JavaScript.
- Register a client in the Console: a `client_id`, for a confidential client a secret shown once, exact-match redirect URIs, and scopes.
- Redirect to `/oauth/authorize` with PKCE (S256), `state` and optionally `nonce`. Canopy redirects back with a `code`; a confidential client's backend exchanges it at `/oauth/token` with the client secret, a public client with its `client_id` and the PKCE verifier.
- The application names the language of the hosted pages and emails: pass `ui_locales` (your app's language, `ui_locales=es`) on the authorize URL. The pages have no language links. Without it they follow the person's stored language, then the browser's, then the Environment's **Default Language**. Store a person's language on the identity or invitation with `locale` so the emails sent outside a sign-in use it too.
- A browser still signed in to Canopy gets a code back with no form. `prompt=login` always shows the form; `prompt=none` shows no page and answers `login_required` or `interaction_required` when it cannot sign in silently.
- The hosted sign-up and invitation pages ask the Environment's sign-up fields, and a person who owes a required answer is asked it on **Finish your profile** after the last step of the sign-in, before the code comes back. The application builds nothing for either; a silent request for that person answers `interaction_required`.
- The token response is plain OAuth: `access_token`, `id_token` and an opaque `refresh_token`. Both JWTs carry `aud`, your `client_id`: verify the access token's issuer, audience and `type`.
- Refresh with `grant_type=refresh_token` at `/oauth/token`. Sign out with both `/oauth/revoke` and the `end_session_endpoint` (with `id_token_hint`).
- A standard OIDC library (for example `openid-client`) drives the flow; read endpoints from the issuer's discovery document rather than building URLs.
- Social providers the Environment enables appear as buttons on the hosted sign-in and sign-up pages, and the person links or unlinks them on the hosted security page. The application builds nothing for them; their tokens carry `amr` `["fed", "<provider>"]`.
- Where the Environment turns passkey sign-in on, the hosted sign-in page offers **Sign in with a passkey** and passkey autofill on its email field. The application builds nothing for it; the tokens carry `amr` `["hwk", "mfa"]`.
- The hosted pages and the emails they send wear the Environment's branding (`/api/v1/branding`, [node.md](node.md)). On a plan with hosted page customization, each web client can carry its own look over it (`branding` on the OAuth client), so two apps in one Environment sign people in under their own names. A machine client has no hosted pages and takes none.

### Phone apps

A phone app signs in one of two ways, each run by Canopy's SDK for the platform, which keeps the session in the platform's secure storage, refreshes it and batches permission checks:

- **Hosted Login in the system browser** (`CanopyClient`): a public OAuth client with PKCE, opening Canopy's hosted pages in a browser sheet on iOS or a Custom Tab on Android, never in a web view the app controls. Every sign-in method the Environment turns on works with nothing to build, on the hosted pages' full branding (custom CSS and page template included). The person leaves the app for the browser, and iOS first asks them to allow the app to use the sign-in host. Tokens carry the OAuth `client_id` as `aud`. Account settings are Canopy's hosted security page.
- **The embedded sign-in form** (`CanopyDirectClient` with a publishable key marked **Native**, and the SDK's form over it): Canopy's sign-in screens drawn with the platform's own views inside the app, with every method the Environment turns on, its sign-up fields, second factors and invitations, and the embedded account form for the person's security settings. Single sign-on and social providers still open the browser and come back. The form takes the Environment's look as data, with the app's own colors, radii, fonts and logo laid over it; custom CSS and the page template never reach it. Passkeys in it need a relying party a phone can use (the Environment's own passkey domain confirmed for phone apps, or its custom auth domain) and the app named on a public OAuth client. Tokens carry the Environment's id as `aud`.

Hosted Login is the recommended way. Use the embedded form when the sign-in must stay inside the app's own screens. The two keep separate sessions: pick one per app, and read the session from the client that signed the person in. An API serving both kinds of client lists both audiences.

| The app                                   | Hosted Login                                                    | The embedded forms                                                      |
| ----------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Native iOS (Swift, SwiftUI or UIKit)      | The Swift package `Canopy` from `canopy-ios` ([ios.md](ios.md)) | Its second product, `CanopyUI`: `CanopySignInView`, `CanopyAccountView` |
| Native Android (Kotlin, Compose or views) | `com.canopy-io:canopy-android` ([android.md](android.md))       | `com.canopy-io:canopy-android-ui`: `CanopySignIn`, `CanopyAccount`      |
| Flutter, on iOS and Android               | `canopy_flutter` ([flutter.md](flutter.md))                     | The same package: `CanopySignIn`, `CanopyAccount`                       |

- Hosted Login: register a **Public** OAuth client with the app's redirect address and its sign-out address under **Post-logout redirect URLs**. The app's API verifies its access tokens with `audience` set to that `client_id`.
- **A custom scheme or a verified link.** The app returns from sign-in on one of two kinds of address. A private-use scheme (`com.example.app:/callback`, `com.example.app:/signed-out`) works on every Environment and needs nothing else, but any app on the phone can claim a scheme and receive the answer; PKCE keeps that app from signing in with it, not from receiving it. A verified `https` link (`https://auth.example.com/app/<client_id>/callback`, `https://auth.example.com/app/<client_id>/signed-out`) is handed only to the app the domain names, so it is the stronger address: a universal link on iOS, an App Link on Android. It needs an active **custom auth domain** on the Environment, because Canopy serves the two files a phone checks (`/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`) on that domain only, from the app each public client names under **Phone app** (`ios_app`, `android_app`). Use the verified link when the Environment has a custom auth domain, and on iOS when the app's minimum is iOS 17.4 or later; otherwise the scheme. Each reference has the steps under "A verified link on a custom auth domain".
- The embedded form: a **Native** publishable key (**Access Control → Integrations → Publishable Keys**, **Create Key**, **Used by**), and for single sign-on and social sign-in a return address under **Redirect URLs**: one on the app's scheme (`com.example.app:/sso`), which the SDK binds to the app with PKCE, or the stronger `https` address on a domain verified for the app. The app's API verifies its access tokens with the Environment's id as `audience`. Each reference has the steps under "Sign-in inside the app: the embedded forms".
- An app that must draw its own screens uses the SDK's `CanopyDirectClient` rather than calling `/v1/identity/auth/*` itself; it then builds every step the form would have drawn. An app none of the three SDKs covers runs Hosted Login with a standard OpenID Connect library, as a public client with PKCE in the system browser, or calls the Direct API with a native key and stores the refresh token itself, in the Keychain or the Android Keystore ("Where the refresh token lives" below).

## Where the refresh token lives

A publishable key has a type, `web` or `native`, and the session keeps the delivery it started with:

- **`web`**: the refresh token arrives as an httpOnly cookie (`ca_identity_refresh_token`, `Path=/v1/identity/auth`, host-only). The access token is in the response body.
- **`native`**: the refresh token arrives in the response body, for a mobile or desktop app to keep in the OS keychain.
- **A trusted backend** that sends a secret API key (`X-API-Key: cnpy_…`) from the same Environment alongside the publishable key also receives the refresh token in the body. This is the backend proxy (BFF) pattern.

Which to use for a browser app:

| Situation                                                        | Use                                                                                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| The app is served from the same site Canopy's cookies are set on | Nothing extra                                                                                                                                    |
| The app is on its own domain and the team can add a DNS record   | A **custom auth domain** (Console: Integrations → Custom Auth Domain), recommended                                                               |
| The app is on its own domain and DNS is out of the team's hands  | A **backend proxy**: the browser talks only to the app's backend, which calls Canopy with the secret key and keeps the refresh token server-side |
| Native or mobile                                                 | A **native** publishable key                                                                                                                     |

In a backend proxy, forward the end user's address and user agent as `X-Canopy-Client-IP` and `X-Canopy-Client-User-Agent`, so sessions and rate limits describe the real user rather than the server.

## Which API key goes where

Two kinds of secret API key, both `cnpy_…`:

- **An Environment key** belongs to one Environment and acts only there. A running backend holds this one: verifying tokens, authorizing, creating identities and assignments. Create it under **Access Control → Integrations → API Keys** for that Environment, with only the scopes the backend calls.
- **An account key** belongs to the Account: it manages Applications and Environments, single sign-on, administrators and billing, and acts in any Environment a request names with `X-Canopy-Environment`. Hold one only in a provisioning script or a CI job, never in a running backend or a browser. Create it under **Tenant → Account API Keys**; it is always scoped, so give it the fewest scopes the script needs ([node.md](node.md)).

## Signing your people in to another company's app

The reverse of your own app signing in with Canopy: an app another company makes signs your people in with the accounts they hold in Canopy. Each is set up in the Console or over the API; none needs the SDK or any code in your app. Choose by what the app supports:

- **It accepts a custom OpenID Connect provider**: every Environment is one. Register the app as an OAuth client marked **Another Company's App** (`app_kind: "third_party"` on `/api/v1/oauth-clients`); an app you build is **Your Own App**, and the choice is fixed at registration. **Who Can Sign In** decides who can, and the app is sent the standard claims of the scopes it asks for, the custom claims released to it and, if you choose, role names, never permissions. Each person approves the app the first time. Its access token names the app's `client_id` as `aud`, carries `app_kind: "third_party"`, and is accepted only at `/oauth/userinfo` (anywhere else, `401 auth.invalid_token_audience`). Every plan. https://canopy-io.com/docs/oauth-clients/outside-apps
- **It signs people in with SAML**: add it as a SAML app (**Integrations → SAML Apps**, **Add SAML App**; `/api/v1/saml-apps`, and the signing certificate at `/api/v1/saml-signing-certificates`). It is not an OAuth client and has no client id or client secret: give the app the Environment's **Sign-In URL**, **Issuer** and **Metadata URL** and its SAML signing certificate, and enter the app's entity ID and ACS URLs. Who can sign in and approval work as for an OAuth outside app; the app is sent a name identifier, the name, the email address, the custom claims released to it and, if you choose, role names, never permissions. Assertions are signed, never encrypted, and signed requests are not checked. Single logout is left out, and so is a sign-in started at Canopy: a sign-in always starts at the app, and Canopy has no page of apps. Pro and Enterprise: adding or changing one needs the plan, signing in never does. https://canopy-io.com/docs/oauth-clients/saml-apps
- **It has a SCIM 2.0 service**: turn on provisioning on the app's **Provisioning** tab, for either kind above (or `/api/v1/app-provisioning/:id`, the app's id), with the app's SCIM address and a token the app issues. Canopy then creates, updates and deactivates the app's accounts for the people the app admits: a name and an email address, no groups, roles or passwords. This sends people out of Canopy, the opposite of directory sync, where an organization's identity provider sends its people in over SCIM. Pro and Enterprise. https://canopy-io.com/docs/oauth-clients/provisioning

## Which credential an agent holds

A key names no person, so an agent running on one acts as the key, and nothing records who asked. Choose by what the agent calls and for whom:

- **An AI agent calling the app's own API**: an **agent**, a principal of its own on the Account. Create it under **Tenant → Agents** (**Create Agent**, or `canopy.agents.create` with an account key holding `agent.manage`): it has owners, the people on the Account's team who answer for it; it is added to each Environment it works in; it holds roles there like anyone; it signs in with a credential of its own per Environment, a key pair (recommended) or a secret; and it can be suspended across the Account, in one Environment, or in one organization. The agent signs in with `CanopyAgent` in `@canopy-io/node`, and the API authorizes it from its own grants ([node.md](node.md), "AI agents"). Never a key: a key manages Canopy, and is never what the app's API checks.
- **The same agent acting for a signed-in person**: `CanopyAgent`'s `actFor` exchanges the person's access token for a `delegated` one. It names both (`sub` the person, `act.sub` the agent), reaches only what both hold, and every exchange is in the audit log. Never hand the agent the person's own token: it would hold everything the person holds.
- **An assistant working in Canopy for an administrator**: the account MCP server, signed in as that administrator, within their role and the capabilities they approve.
- **An agent working in Canopy on its own** (a provisioning job): a key of its own, an Environment key unless its job spans Environments, with only the scopes it calls and an expiry.

## Finding the issuer and Environment id

Each Environment is its own issuer: `https://<api origin>/environments/<environment_id>`, or `https://<custom auth domain>` once one is active. The Console shows the issuer, discovery and JWKS URLs under Tokens & Keys → Signing keys, and every OAuth client response includes `issuer`. Pass `environmentId` to `TokenVerifier` for the default issuer, or `issuer` for a custom domain or a self-hosted instance. A self-hosted instance can instead set `CANOPY_BASE_URL` for the process: the client calls it and `environmentId` resolves under it, so the code stays what it is on hosted Canopy.

## Credentials, in one place

| Value                                                 | Where it may live                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `cnpy_…` API key                                      | Server only. One credential per request: sending an API key and a bearer token together answers `400`. |
| OAuth client secret (a confidential client's)         | Server only                                                                                            |
| `pk_…` publishable key, OAuth `client_id`, issuer URL | Anywhere, including browser bundles                                                                    |

## What a front-end permission check is for

In a browser, `checkPermission` (`@canopy-io/browser`) `usePermission` or `<Can>` (`@canopy-io/react`), and `CanopyPermissions` or `*canopyCan` (`@canopy-io/angular`) decide what a page shows: a button the person cannot use is hidden. They never authorize. Anyone can change what their own browser runs, and an answer is held until the token is refreshed, so a permission removed meanwhile can leave a control showing for up to about 15 minutes. The backend verifies the token and checks the permission on every request ([node.md](node.md), [nestjs.md](nestjs.md)).

On a phone the same holds for the mobile SDKs' `checkPermission` and `checkPermissions`, and Flutter's `CanopyCan`: they decide what a screen shows, and anyone can change what their own phone runs.

## A sign-up field or `metadata`

Two places hold facts about a person, and they are not interchangeable:

- **A sign-up field** is a question the person answers: a company, a team size, an agreement to the terms. Define it in the Environment's sign-up fields (part of its branding: the **Fields** tab of the Branding editor, or `signup_fields` on `PATCH /api/v1/branding`, the whole list in order, `null` for the default of email and password alone). Every form that creates a person asks it (the hosted pages, the embedded form, the Direct API), checks the answer, and keeps it on the identity in `profile`, apart from `metadata`. A required field is asked of everyone at their next sign-in, not only of new people. The person sees and changes their own answer where the field lets them (`person_can_see`, `person_can_edit`). Up to 20 fields of your own, which need hosted page customization on the Account's plan (Starter and up); the built-in `first_name` and `last_name` are on every plan. An OAuth client's own branding cannot carry the list (`400 oauth.client_signup_fields_invalid`).
- **`metadata`** is what your backend decides: a plan, a tenant id, a flag. Only a secret API key writes it, the person never sees it, and nothing checks it.

Ask the person through a field; never build an extra sign-up step of your own to collect it, and never copy an answer into `metadata`. Decide access on `metadata`, or on a field the person cannot edit: an answer the person may edit holds what they typed. A custom claim reads either one (`identity.metadata.<path>`, or `identity.profile.<key>` for a field of your own).
