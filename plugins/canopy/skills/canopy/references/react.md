# React single-page app: `@canopy-io/react`

A React app with no backend of its own signs in exactly as [spa.md](spa.md) describes, as a **public** OAuth client through Hosted Login. `@canopy-io/react` is a thin layer over `@canopy-io/browser`: a provider, hooks and components that read the browser client. It holds no OAuth, request or cache code of its own, and re-exports everything `@canopy-io/browser` exports, so the app installs and imports one package. Set up the client and the Environment's **Allowed web origins** first ([spa.md](spa.md), "Set up, once per Environment").

React 18 or 19. An app with a backend does not use it: the backend exchanges the code as a confidential client ([choosing.md](choosing.md)).

## The provider

```tsx
import { CanopyProvider } from "@canopy-io/react";
import type { ReactNode } from "react";

declare function navigate(to: string, options: { replace: boolean }): void;

// Wrap the app once, inside the router so the callback can navigate.
export function Root({ children }: { children: ReactNode }) {
  return (
    <CanopyProvider
      issuer="https://auth.canopy-io.com/environments/<environment_id>"
      clientId="<public client_id>"
      redirectUri={`${location.origin}/callback`}
      postLogoutRedirectUri={`${location.origin}/`}
      onRedirectCallback={(returnTo) => navigate(returnTo, { replace: true })}
    >
      {children}
    </CanopyProvider>
  );
}
```

- `scopes` defaults to `openid`, `profile` and `email`. The `permissions` scope works only on a client registered with it: a client created with the defaults may request `openid`, `profile` and `email` alone, and refuses any other scope with `invalid_scope`, so every sign-in fails. Add `"permissions"` to `scopes` only when the OAuth client's **Scopes** (ticked in the Console's **Register OAuth Client** or **Edit OAuth Client** dialog, or `scopes` on the API) include it; when you cannot tell, leave `scopes` out. Every check still works without it, asked from the API instead of answered by the token.
- The provider creates one client and starts it once: it finishes a sign-in Canopy has just answered, or resumes the session silently (`prompt=none`) and comes back to the page. StrictMode's double effect is safe; the runs are shared. Never call `start()` yourself beside it.
- `onRedirectCallback` gets the page the sign-in started on, always a path on the app's origin (anything else comes back as `/`); hand it to the app's router (React Router's `navigate`, Next.js's `router.replace`). Without it the provider replaces the address through `history`, which a router does not see.
- `resume={false}` on a public site: a sign-in coming back is still finished, but an anonymous visitor is never sent to Canopy.
- To use the same client outside React (a fetch wrapper, a router loader), create it with `createCanopyBrowserClient` and pass `client={canopy}` instead of the options.
- It renders on the server and does nothing there. Next.js App Router: put the provider in a `"use client"` component; the package's modules are already marked. A Next.js app with a server of its own signs in there instead, with `@canopy-io/nextjs` ([nextjs-app.md](nextjs-app.md)): pages arrive signed in and no token reaches the browser.

## Signing in, and the person

```tsx
import {
  CanopyAuthError,
  SignedIn,
  SignedOut,
  useAuth,
  useUser,
} from "@canopy-io/react";

export function Header() {
  const { signIn, signOut, error } = useAuth();
  const user = useUser<{ plan?: string }>();

  return (
    <header>
      <SignedOut>
        <button onClick={() => void signIn()}>Sign in</button>
        {/* needsSignIn is the normal answer for someone with no session. */}
        {error && !(error instanceof CanopyAuthError && error.needsSignIn) ? (
          <p>Sign-in failed: {error.name}</p>
        ) : null}
      </SignedOut>
      <SignedIn>
        <span>
          {user?.email} ({user?.plan ?? "free"})
        </span>
        <button onClick={() => void signOut()}>Sign out</button>
      </SignedIn>
    </header>
  );
}
```

- `useAuth()`: `{ status, isLoading, isSignedIn, userId, orgId, getAccessToken, signIn, signOut, error }`. `status` is `loading` until the provider knows, then `signed-in` or `signed-out`. `signOut()` also signs the person out in the app's other open tabs.
- `<SignedIn>` and `<SignedOut>` render nothing while loading, so a sign-in button does not flash. `<RequireAuth fallback={…}>` sends a signed-out reader to Canopy's sign-in and back to the same page: wrap private routes in it.
- `useUser<TCustom>()` returns the ID token's claims (`sub`, `email`, `name`, and the Environment's custom claims marked for the ID token, each optional). Show them; never authorize from them.
- `useAuth().error` is `CanopyAuthError` (Canopy answered; `needsSignIn` means just show the button) or `CanopyConnectionError` (no answer could be read: on a page that never signed in, check **Allowed web origins**).

## The embedded sign-in form

`<SignInForm>`, from `@canopy-io/react/sign-in-form` (not the main entry, which no longer exports it), draws Canopy's sign-in and sign-up screens in your page through the Direct API, with no redirect. It does not need `<CanopyProvider>`, and must not sit inside one: the provider would send the visitor to Canopy's hosted sign-in first.

```tsx
import { useEffect, useState, useSyncExternalStore } from "react";
import { createCanopyDirectClient } from "@canopy-io/react";
import { SignInForm } from "@canopy-io/react/sign-in-form";

// Once, outside React: the rest of the app reads the session here.
const direct = createCanopyDirectClient({
  publishableKey: "pk_…",
  baseUrl: "https://auth.example.com", // the page's own site
});

export function SignInPage({ onDone }: { onDone: () => void }) {
  const session = useSyncExternalStore(
    (listener) => direct.subscribe(listener),
    () => direct.getSnapshot(),
  );
  // Swap the form out on onSignedIn, not on the session: after a new second
  // factor the session is signed in while the form shows the recovery codes.
  const [done, setDone] = useState(false);

  // Restores a session on a reload, after the form has mounted.
  useEffect(() => {
    direct
      .start()
      .then((result) => setDone(result.status === "signed-in"))
      .catch(() => undefined);
  }, []);

  if (done && session.status === "signed-in") {
    return <p>Signed in as {session.identity?.email}</p>;
  }

  return (
    <SignInForm
      client={direct}
      fallback={<p>Loading</p>}
      onSignedIn={() => {
        setDone(true);
        onDone();
      }}
    />
  );
}
```

- Props: `client` (or `publishableKey` and `baseUrl`), `language`, `initialScreen` (`"sign-in"` or `"sign-up"`), `organization` (an organization's id to sign straight into), `appearance` (published `--hp-*` tokens), `returnUrl`, `onSignedIn`, `onScreenChange`, and `className`, `style`, `id`, `fallback`. Rendering again with the same props sends nothing; a new `organization` mounts the form again.
- Sign-up and accepting an invitation ask the Environment's sign-up fields, read from the Environment with nothing to configure. A sign-in whose person owes a required answer shows **Finish your profile** (`onScreenChange` is called with `"finish-profile"`) and calls `onSignedIn` only once it is answered. The `start()` above shares its run with the form, so a social or SSO return held that way also lands on that screen.
- The hooks read the Hosted Login provider, not this session: read it from `direct`, and call your API with `await direct.getAccessToken()`. Your API verifies it with the Environment's id as `audience`.
- When the Environment's **Auth email links land on** is the app's origin, route `/verify-email`, `/reset-password` and `/accept-invite` to a page that renders the same form, outside any sign-in guard: it finishes the emailed link, and accepts an invitation ([choosing.md](choosing.md), "The embedded sign-in form").

## The embedded account form

`<AccountForm>`, from `@canopy-io/react/account-form`, draws Canopy's hosted security page in your page for the person signed in with the same Direct API client: profile, password, email, sessions, second factors, passkeys, recovery codes and linked social accounts. Render it on the app's account route, outside `<CanopyProvider>` and any `<RequireAuth>`, which read the Hosted Login session. It serves only a Direct API session: an app that signs in with Hosted Login links to Canopy's hosted security page instead.

```tsx
import type { CanopyDirectClient } from "@canopy-io/react";
import { AccountForm } from "@canopy-io/react/account-form";

// The one client the sign-in page signs in with, created once outside React.
declare const direct: CanopyDirectClient;
declare function navigate(to: string): void;

export function AccountPage() {
  return (
    <AccountForm
      client={direct}
      fallback={<p>Loading</p>}
      // No session, or it just ended (signing out everywhere included). The
      // form says so and has no sign-in button: the page offers the way back.
      onSessionEnded={() => navigate("/sign-in")}
    />
  );
}
```

- Props: `client` (or `publishableKey` and `baseUrl`), `language`, `initialScreen` (`"security"` or `"profile"`), `appearance`, `returnUrl` (where linking a social account comes back to: one of the Environment's **Redirect URLs**), `onSessionEnded` (with `{ reason }`, `"ended"` or `"signed-out-everywhere"`), `onScreenChange`, and `className`, `style`, `id`, `fallback`.
- The form calls `direct.start()` itself, which also finishes a social account link the page came back from. If the page calls `start()` too, call it in an effect, after the form has mounted.
- A rename or a new address made in the form reaches `direct.getIdentity()` and the snapshot with no request of their own.
- The **Profile** tab holds the name and the person's answers to the sign-up fields they may see, saved together from one save bar; a field the person may not edit is read-only. To read the answers yourself, `await direct.getProfile()` returns them in `profile`.

## Calling your API

```tsx
import { useAccessToken } from "@canopy-io/react";
import { useEffect, useState } from "react";

interface Deal {
  id: string;
  name: string;
}

export function Deals() {
  const getAccessToken = useAccessToken();
  const [deals, setDeals] = useState<Deal[]>([]);

  useEffect(() => {
    void (async () => {
      // Refreshed first when it is about to expire; null once signed out.
      const token = await getAccessToken();

      if (!token) {
        return;
      }

      const res = await fetch("/api/deals", {
        headers: { Authorization: `Bearer ${token}` },
      });

      setDeals((await res.json()) as Deal[]);
    })();
  }, [getAccessToken]);

  return (
    <ul>
      {deals.map((deal) => (
        <li key={deal.id}>{deal.name}</li>
      ))}
    </ul>
  );
}
```

Ask for the token on every call; never keep it in state, a ref or storage. `getAccessToken` is the same function for the provider's lifetime, so it is safe in effect dependencies. Your API verifies the token with `TokenVerifier` and `audience` set to the public `client_id` ([node.md](node.md)).

## Show only what the person may do

```tsx
import { Can, usePermission } from "@canopy-io/react";

export function DealActions({ teamId }: { teamId: string }) {
  const exporting = usePermission("deals.export");

  return (
    <div>
      <Can permission="deals.update" nodeId={teamId}>
        <button>Edit</button>
      </Can>
      {exporting.allowed ? <button>Export</button> : null}
      {exporting.isLoading ? <span>Checking…</span> : null}
    </div>
  );
}
```

- `<Can permission nodeId fallback>` and `usePermission(permission, { nodeId })` answer whether the person holds the permission at `nodeId` (walking its ancestors), or anywhere in the Environment without one. `usePermissions(checks)` asks several and answers in their order.
- `allowed` is `false` while loading and on an error: nothing appears that the person cannot use.
- The browser client answers: an Environment-wide check from the token's `permissions` claim and a check at the session's organization from `org_permissions`, with no request; other checks go in one request per render, and answers are held until the token changes. A re-render asks nothing new. Never add a cache, a timer, a `useEffect` that re-checks, or a hand-written `fetch` to the evaluate route beside it: each multiplies the requests every visitor's browser makes.
- These checks decide what renders. They never replace the API's own check: the backend authorizes every request ([node.md](node.md), [nestjs.md](nestjs.md)).

## Organizations

```tsx
import { useOrganization, useOrganizationList } from "@canopy-io/react";

export function OrganizationSwitcher() {
  const { orgId, switchOrganization } = useOrganization();
  const { organizations, isLoading } = useOrganizationList();

  if (isLoading) {
    return null;
  }

  return (
    <select
      value={orgId ?? ""}
      onChange={(event) => void switchOrganization(event.target.value)}
    >
      {organizations.map((organization) => (
        <option key={organization.id} value={organization.id}>
          {organization.name}
        </option>
      ))}
    </select>
  );
}
```

- `useOrganization()`: `{ orgId, orgRoles, orgScope, switchOrganization }`, read from the access token. `switchOrganization(id)` is a sign-in round trip into that organization that comes back to the current page.
- `useOrganizationList()`: `{ organizations, isLoading, error }`, the organizations the person belongs to, by name, each with `id`, `name`, `slug`, `roles`, `administers` and `portal_access`. Read once and held until the token changes.
- Only for an Environment with organizations on ([access-models.md](access-models.md)).

## Mistakes specific to React

- Calling `createCanopyBrowserClient` inside a component body makes a client per render: let the provider create it, or create it once at module level and pass `client`.
- Rendering a private page's content and redirecting in an effect when `isSignedIn` is false: the content shows while loading. Use `<RequireAuth>`, or render on `status`.
- Treating `isLoading` as signed out sends a signed-in person to Canopy on every reload.
