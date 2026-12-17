# Next.js app: `@canopy-io/nextjs`

A Next.js App Router app signs in on its own server as a **confidential** OAuth client through Hosted Login. `@canopy-io/nextjs` holds the session in an encrypted, HttpOnly cookie that only the server can read, refreshes it in the proxy, and answers permission checks in server components, route handlers and server actions. A page arrives already signed in, and a protected route turns a signed-out visitor away before any HTML is sent. Token verification and permission checks are `@canopy-io/node`'s (`TokenVerifier`, `LocalAuthorizer`); the package installs it.

Next.js 15.5 or 16, Node.js runtime. A Next.js app with no server of its own (a static export) is a single-page app instead: [react.md](react.md).

## Set up, once per Environment

1. Register an OAuth client (Console: Integrations → OAuth Clients) with **Client Type** **Confidential**, the redirect URI `https://app.example.com/auth/callback`, and `https://app.example.com/` as a post-logout redirect URL.
2. Set the server's environment variables. None is ever exposed to the browser: never prefix one with `NEXT_PUBLIC_`.

```bash
CANOPY_ISSUER=https://auth.canopy-io.com/environments/<environment_id>
CANOPY_CLIENT_ID=<client_id>
CANOPY_CLIENT_SECRET=<client_secret>
CANOPY_APP_URL=https://app.example.com
# Seals the session cookie: at least 32 characters, from `openssl rand -base64 32`.
CANOPY_SECRET=<random secret>
# Only for permission checks at a node: a secret API key from the same Environment.
CANOPY_API_KEY=<secret API key>
```

## The proxy

```ts
// proxy.ts at the project root (Next.js 16)
import { canopyProxy } from "@canopy-io/nextjs";

// A signed-out visitor to /reports, or anything under it, is sent to sign in
// and back to the page they asked for.
export default canopyProxy({ protect: ["/reports", "/settings"] });

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

- On Next.js 15.5 the file is `middleware.ts`, and `config` adds `runtime: "nodejs"`. The package does not run on the edge runtime.
- The proxy answers `/auth/sign-in`, `/auth/callback` and `/auth/sign-out` itself; the app writes no route for them. Link to them: `<a href="/auth/sign-in?returnTo=/reports">` and `<a href="/auth/sign-out">`. `returnTo` is only ever a path on this site; anything else comes back to `/`. A `<Link href="/auth/sign-out">` works too: only a navigation signs out, and a fetch or prefetch of the route is answered `403` and ends nothing, so never call it with `fetch`.
- On every other request it opens the cookie and reads the access token's expiry. That sends nothing to Canopy. Shortly before the token expires it refreshes, once for all the requests of a page that arrive together. Requests on other instances that refresh at the same moment are all answered with the same new refresh token, so none signs the person out: never add a lock or a shared store for refreshes.
- Only Canopy refusing the refresh token ends a session. A `429`, a server error or a timeout keeps the cookies: the request goes on with the access token while it is valid, and once it has expired a protected page is answered `429` with `Retry-After`, or `502`, and the next request tries again. Do not sign the person out yourself on a failed refresh. `CanopySessionError` carries `refusesSession`, `status` and `retryAfter`.
- The embedded forms' calls carry the browser's address to Canopy, which records and rate-limits each person by it. On Vercel there is nothing to set. On any other host, set one of two options on `canopyProxy`: `trustedProxyHops`, how many of the app's own proxies add to `X-Forwarded-For` (one reverse proxy or load balancer: `1`; a CDN in front of it: `2`), or `clientAddress: (request) => …` where the host provides the address another way. With neither, no address is sent: the app works, but Canopy counts every visitor as one caller, so they share one sign-in limit, and the proxy warns once in production. Ask the user what stands in front of the app; never guess the number. Set too high, a caller writes their own address; too low, everyone shares one proxy's address. A value that is not an IP address, one with a port included, is never sent. An app that signs in only through Hosted Login sends no address and needs neither.
- `scopes` defaults to `openid`, `profile` and `email`. Add `"permissions"` only when the OAuth client's **Scopes** include it: a client created with the defaults refuses it with `invalid_scope`, and every sign-in fails. With it, checks with no node cost no request.

## Who is signed in, and what they may do

```tsx
// app/deals/[teamId]/page.tsx, a server component
import { auth } from "@canopy-io/nextjs";

export default async function DealsPage({
  params,
}: {
  params: Promise<{ teamId: string }>;
}) {
  const { teamId } = await params;
  const { isSignedIn, user, can } = await auth();

  if (!isSignedIn) {
    return <a href={`/auth/sign-in?returnTo=/deals/${teamId}`}>Sign in</a>;
  }

  return (
    <>
      <p>Signed in as {user?.email}</p>
      {(await can("deals.write", { nodeId: teamId })) && (
        <button>Edit deals</button>
      )}
    </>
  );
}
```

- `auth()` works in server components, route handlers and server actions. It returns `isSignedIn`, `userId`, `user` (the ID token's claims: show them, never authorize from them), `claims` (the verified access token's), `organization` (`{ orgId, orgRoles, orgScope }`), `accessToken` and `can`. Calling it several times in one render verifies once.
- `can(permission, { nodeId })` is whether the person holds the permission at `nodeId` (walking its ancestors), or anywhere in the Environment without one. A check with no node is answered from the token's `permissions` claim, and a check at the session's organization from `org_permissions`, with no request. Any other check reads the identity's grants with `CANOPY_API_KEY` and holds them for 60 seconds, revalidating with an `ETag`; a repeated check asks nothing new.
- Take `nodeId` from your own data or the route (then authorize the write against the same node), never from a value the browser posts that the server does not check.

## Calling your own API, and actions that write

```ts
// app/deals/actions.ts
"use server";

import { auth } from "@canopy-io/nextjs";

declare function saveDeal(teamId: string, title: string): Promise<void>;

export async function createDeal(teamId: string, title: string): Promise<void> {
  const { isSignedIn, can } = await auth();

  // A server action is a public endpoint: authorize here, not only in the page.
  if (!isSignedIn || !(await can("deals.write", { nodeId: teamId }))) {
    throw new Error("Not allowed");
  }

  await saveDeal(teamId, title);
}

export async function listDeals(): Promise<unknown> {
  const { accessToken } = await auth();
  const response = await fetch("https://api.example.com/deals", {
    headers: { Authorization: `Bearer ${accessToken ?? ""}` },
  });

  return response.json();
}
```

- A separate API verifies the token with `TokenVerifier` and `audience` set to the same `client_id` ([node.md](node.md)).
- `accessToken` is for server code only. Never pass it to a client component, put it in a cookie of your own, or render it.

## Signing in on your own page

`<SignInForm>` from `@canopy-io/nextjs/sign-in-form` draws Canopy's sign-in and sign-up screens in a page of the app. Its calls go to the proxy's `/auth/direct`, which signs the person in as your server and seals the session into the same cookie: no token reaches the browser, and `auth()` works as after Hosted Login.

- Set `CANOPY_PUBLISHABLE_KEY` (the Environment's **Web** key) and `CANOPY_API_KEY` (a secret key of the same Environment) beside the variables above; `CANOPY_CLIENT_ID` and `CANOPY_CLIENT_SECRET` are needed only if the app also uses Hosted Login. On a custom auth domain, whose issuer names no Environment, add `CANOPY_ENVIRONMENT_ID`.
- Add the app's origin to **Allowed web origins**: the form reads the Environment's configuration, words and CSS from Canopy in the browser.
- `canopyProxy({ protect: [...], signInPage: "/sign-in" })` sends signed-out visitors to your page instead of Hosted Login.

```tsx
// app/sign-in/page.tsx, a server component
import { signInFormProps } from "@canopy-io/nextjs";
import { SignInForm } from "@canopy-io/nextjs/sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { returnTo } = await searchParams;

  return <SignInForm {...await signInFormProps()} returnTo={returnTo ?? "/"} />;
}
```

`signInFormProps()` is async: always `{...await signInFormProps()}`. It hands the form the publishable key, Canopy's origin, the proxy's route and who the session cookie names (`identity`), never a token or a secret. After a sign-in the form goes to `returnTo`, a path on the app's site, and refreshes the route so server components render signed in.

- `organization` (an organization's id) signs straight into it; `returnUrl` is where a social or SSO sign-in comes back to, one of the Environment's **Redirect URLs**.
- Sign-up and accepting an invitation ask the Environment's sign-up fields, with nothing to configure. A sign-in whose person owes a required answer shows **Finish your profile** (`onScreenChange` is called with `"finish-profile"`): the proxy forwards `POST …/login/profile`, and seals the session into the cookie, and the form goes to `returnTo`, only once the answers are saved. Through Hosted Login the hosted pages ask the same fields before the callback.
- The proxy also forwards the form's invitation and emailed-link calls. When the Environment's **Auth email links land on** is the app's origin, render the same form at `app/verify-email/page.tsx`, `app/reset-password/page.tsx` and `app/accept-invite/page.tsx`, outside `protect`, before changing that setting. An invitation is accepted with the session cookie's person when they are the one invited, and someone signed in as another person is offered **Sign out**.

A person in several organizations moves between them with `switchOrganization(id)` on a Direct API client in `session: "server"` mode (`createCanopyDirectClient` from `@canopy-io/browser`, which comes with this package; pnpm needs it in your own `package.json` too), built from the same props. The proxy sends the switch with the session's refresh token, seals the new session into the cookie and drops the step-up proof; the page receives who is signed in and no token. Call `router.refresh()` after it, so `auth()` reads the new organization. The proxy forwards no organization list: take the ids from your server, and the session's organization from `(await auth()).organization.orgId`, passed as `current` so the select shows it.

```tsx
// app/organization-switch.tsx, rendered by a server component with
// {...await signInFormProps()}, the organizations, and
// current={(await auth()).organization.orgId ?? null}
"use client";

import { createCanopyDirectClient } from "@canopy-io/browser";
import type { SignInFormConfig } from "@canopy-io/nextjs";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

export function OrganizationSwitch({
  organizations,
  current,
  ...config
}: SignInFormConfig & {
  organizations: { id: string; name: string }[];
  current: string | null;
}) {
  const router = useRouter();
  const direct = useMemo(
    () =>
      createCanopyDirectClient({
        publishableKey: config.publishableKey,
        baseUrl: config.directPath,
        publicBaseUrl: config.canopyOrigin,
        session: "server",
        identity: config.identity,
      }),
    [
      config.publishableKey,
      config.directPath,
      config.canopyOrigin,
      config.identity,
    ],
  );

  async function choose(organizationId: string): Promise<void> {
    const step = await direct.switchOrganization(organizationId);

    // Any other step is a second factor the organization asks for first:
    // answer it as after a sign-in, then refresh.
    if (step.status === "signed-in") {
      router.refresh();
    }
  }

  return (
    <select
      value={current ?? ""}
      onChange={(event) => void choose(event.target.value)}
    >
      {current === null && <option value="">Choose an organization</option>}
      {organizations.map((organization) => (
        <option key={organization.id} value={organization.id}>
          {organization.name}
        </option>
      ))}
    </select>
  );
}
```

`useOrganization().switchOrganization` in `@canopy-io/react` is a Hosted Login round trip in the browser; it does not move a session this server holds.

## The account page

`<AccountForm>` from `@canopy-io/nextjs/account-form`, with `accountFormProps()` from `@canopy-io/nextjs`, draws Canopy's hosted security page in a page of the app for the person the session cookie names: profile, password, email, sessions, second factors, passkeys, recovery codes and linked social accounts. Its calls go through the same `/auth/direct` route, which adds the session's token and keeps the step-up proof in its own cookie, so neither reaches the browser.

It serves only a session the embedded sign-in form opened. For a person signed in through Hosted Login, `accountFormProps()` throws `CanopyConfigError` and the proxy refuses the account calls with `403 hosted_session`: link that person to Canopy's hosted security page instead. Add the page to `protect`, and to **Redirect URLs** to offer linking social accounts. Signing out everywhere from the form clears the session cookie.

```tsx
// app/account/account-panel.tsx
"use client";

import type { AccountFormConfig } from "@canopy-io/nextjs";
import { AccountForm } from "@canopy-io/nextjs/account-form";
import { useRouter } from "next/navigation";

// A client component, so the page can react when the session ends: the form
// says so, has no sign-in button and does not navigate.
export function AccountPanel(props: AccountFormConfig) {
  const router = useRouter();

  return (
    <AccountForm
      {...props}
      onSessionEnded={() => router.push("/sign-in?returnTo=/account")}
    />
  );
}
```

```tsx
// app/account/page.tsx, a server component
import { accountFormProps, type AccountFormConfig } from "@canopy-io/nextjs";
import type { ReactNode } from "react";

// The client component above, from ./account-panel.
declare function AccountPanel(props: AccountFormConfig): ReactNode;

export default async function AccountPage() {
  return <AccountPanel {...await accountFormProps()} />;
}
```

`accountFormProps()` is async, and hands the form the same values as `signInFormProps()`. `<AccountForm>` also takes `language`, `initialScreen` (`"security"` or `"profile"`), `appearance`, `returnUrl`, `onScreenChange`, `fallback` and `className`.

The **Profile** tab holds the name and the person's answers to the sign-up fields they may see, saved together from one save bar. A server component that needs an answer reads it with an API key from the identity's detail (`GET /api/v1/identities/:id/detail`, in `profile`; [node.md](node.md)).

## Client components

```tsx
// app/layout.tsx
import { auth, clientSession } from "@canopy-io/nextjs";
import { CanopySessionProvider } from "@canopy-io/nextjs/client";
import type { ReactNode } from "react";

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <CanopySessionProvider session={clientSession(await auth())}>
          {children}
        </CanopySessionProvider>
      </body>
    </html>
  );
}
```

```tsx
// app/avatar.tsx
"use client";

import { useCanopySession } from "@canopy-io/nextjs/client";

export function Avatar() {
  const { isSignedIn, user } = useCanopySession();

  return isSignedIn ? (
    <span>{user?.name}</span>
  ) : (
    <a href="/auth/sign-in">Sign in</a>
  );
}
```

- `clientSession` hands a client component who is signed in and the organization, and no token. The client entry sends no request.
- A permission answer reaches a client component as a prop, decided by `can()` in the server component that renders it. Never add `@canopy-io/react` or `@canopy-io/browser` to a Next.js app that uses this package: it would start a second, browser-side sign-in. The one exception is the `session: "server"` Direct API client above, which holds no token.

## Upgrading from 0.2

- `<SignInForm>` moved from `@canopy-io/nextjs/client` to `@canopy-io/nextjs/sign-in-form`; `CanopySessionProvider` and `useCanopySession` stay on `@canopy-io/nextjs/client`.
- `signInFormProps()` is async: `{...await signInFormProps()}`.
- Every cookie the package sets is renamed and resealed, with the `__Host-` prefix over HTTPS (`__Host-canopy_session.0` and on). Cookies under the old names are not read, so everyone signs in once more after the upgrade, and a remembered device asks for its second factor again. Tell the user before releasing it.
- With the embedded forms on a host other than Vercel, set `trustedProxyHops` or `clientAddress` (see "The proxy"). Since 0.5 neither has a default there.

## Mistakes specific to Next.js

- **The embedded forms deployed off Vercel with no `trustedProxyHops` or `clientAddress`.** Every visitor then shares one sign-in limit at Canopy, and a busy app locks its own users out (see "The proxy").
- **A secret in a `NEXT_PUBLIC_` variable.** `CANOPY_CLIENT_SECRET`, `CANOPY_SECRET` and `CANOPY_API_KEY` stay server-only.
- **A protected page with no check of its own.** `protect` turns signed-out visitors away; a page or action that needs a permission still calls `can()` for it.
- **A `TokenVerifier` or `LocalAuthorizer` created per request beside `auth()`.** The package keeps one of each for the process; a new one per request reads the signing keys and the grants every time.
- **The edge runtime.** The package needs Node.js; on Next.js 15.5 set `runtime: "nodejs"` in `middleware.ts`.
- **`signInFormProps()` without `await`.** It is async; spreading the promise hands the form nothing it needs.
- **The account form for a Hosted Login session.** `accountFormProps()` throws for one; link that person to Canopy's hosted security page.
- **On a serverless host, a cold instance for every page.** Each cold start reads the grants in full again; keep instances warm when pages check permissions at nodes.
