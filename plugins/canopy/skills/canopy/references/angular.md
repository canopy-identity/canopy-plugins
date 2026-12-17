# Angular single-page app: `@canopy-io/angular`

An Angular app with no backend of its own signs in exactly as [spa.md](spa.md) describes, as a **public** OAuth client through Hosted Login. `@canopy-io/angular` is a thin layer over `@canopy-io/browser`: providers, signal services, a route guard, an HTTP interceptor and structural directives that read the browser client. It holds no OAuth, request or cache code of its own, and re-exports everything `@canopy-io/browser` exports, so the app installs and imports one package. Set up the client and the Environment's **Allowed web origins** first ([spa.md](spa.md), "Set up, once per Environment").

Angular 20, 21 or 22, standalone APIs. An app with a backend does not use it: the backend exchanges the code as a confidential client ([choosing.md](choosing.md)).

## The providers

```ts
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import type { ApplicationConfig } from "@angular/core";
import { provideRouter, type Routes } from "@angular/router";
import { canopyAuthInterceptor, provideCanopy } from "@canopy-io/angular";

declare const routes: Routes;

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideCanopy({
      issuer: "https://auth.canopy-io.com/environments/<environment_id>",
      clientId: "<public client_id>",
      redirectUri: `${location.origin}/callback`,
      postLogoutRedirectUri: `${location.origin}/`,
      // The interceptor attaches the token to these origins and no other.
      apiOrigins: ["https://api.example.com"],
    }),
    provideHttpClient(withInterceptors([canopyAuthInterceptor])),
  ],
};
```

- `provideCanopy` starts the client once, before the router's first navigation: it finishes a sign-in Canopy has just answered, or resumes the session silently (`prompt=none`), and puts the page the sign-in started on in the address bar, so the first navigation lands there. That page is always a path on the app's origin (anything else comes back as `/`). Never call `start()` yourself beside it. The router never sees the callback path, so it needs no route.
- `resume: false` on a public site: a sign-in coming back is still finished, but an anonymous visitor is never sent to Canopy.
- `scopes` defaults to `openid`, `profile` and `email`. The `permissions` scope works only on a client registered with it: a client created with the defaults refuses any other scope with `invalid_scope`, and every sign-in fails. Add `"permissions"` only when the OAuth client's **Scopes** (ticked in the Console's **Register OAuth Client** or **Edit OAuth Client** dialog, or `scopes` on the API) include it; when you cannot tell, leave `scopes` out. Every check still works without it, asked from the API instead.
- `canopyAuthInterceptor` adds `Authorization: Bearer` with a current token (refreshed first when it is about to expire) to requests for `apiOrigins` only. Never add the token by hand, and never list a third party's origin. Your API verifies it with `TokenVerifier` and `audience` set to the public `client_id` ([node.md](node.md)).
- It does nothing during server rendering: the client is created without touching a browser global, and it starts only in a browser.

## Routes that need a signed-in person

```ts
import type { Routes } from "@angular/router";
import { canopyAuthGuard } from "@canopy-io/angular";

declare const ReportsPage: new () => object;
declare const HomePage: new () => object;

export const routes: Routes = [
  { path: "", component: HomePage },
  // A signed-out reader is sent to Canopy's sign-in and back to this URL.
  { path: "reports", component: ReportsPage, canActivate: [canopyAuthGuard] },
  { path: "**", redirectTo: "" },
];
```

## Signing in, and the person

```ts
import { Component, inject } from "@angular/core";
import {
  CanopyAuth,
  CanopyAuthError,
  CanopySignedInDirective,
  CanopySignedOutDirective,
} from "@canopy-io/angular";

@Component({
  selector: "app-header",
  imports: [CanopySignedInDirective, CanopySignedOutDirective],
  template: `
    <ng-container *canopySignedOut>
      <button (click)="auth.signIn()">Sign in</button>
      @if (failed()) {
        <p>Sign-in failed: {{ auth.error()?.name }}</p>
      }
    </ng-container>
    <ng-container *canopySignedIn>
      <span>{{ auth.user()?.email }}</span>
      <button (click)="auth.signOut()">Sign out</button>
    </ng-container>
  `,
})
export class HeaderComponent {
  readonly auth = inject(CanopyAuth);

  /** needsSignIn is the normal answer for someone with no session. */
  failed(): boolean {
    const error = this.auth.error();

    return (
      error !== null && !(error instanceof CanopyAuthError && error.needsSignIn)
    );
  }
}
```

- `CanopyAuth` signals: `status()` (`loading` until the session is known, then `signed-in` or `signed-out`), `isLoading()`, `isSignedIn()`, `user()` (the ID token's claims; show them, never authorize from them), `organization()`, `accessTokenClaims()` and `error()`. Methods: `signIn()`, `signOut()`, `getAccessToken()`, `switchOrganization(id)`. `signOut()` also signs the person out in the app's other open tabs.
- `*canopySignedIn` (with an optional `else`) and `*canopySignedOut` render nothing while the session loads, so a sign-in button does not flash.
- `error()` is `CanopyAuthError` (Canopy answered; `needsSignIn` means just show the button) or `CanopyConnectionError` (no answer could be read: on a page that never signed in, check **Allowed web origins**).

## Show only what the person may do

```ts
import { Component, computed, inject, input } from "@angular/core";
import { CanopyCanDirective, CanopyPermissions } from "@canopy-io/angular";

@Component({
  selector: "app-deal-actions",
  imports: [CanopyCanDirective],
  template: `
    <button *canopyCan="'deals.update'; nodeId: teamId(); else: readOnly">
      Edit
    </button>
    <ng-template #readOnly><span>Read only</span></ng-template>
    @if (exporting().allowed) {
      <button>Export</button>
    }
  `,
})
export class DealActionsComponent {
  readonly teamId = input.required<string>();
  readonly #permissions = inject(CanopyPermissions);
  /** Anywhere in the Environment: the token may answer it with no request. */
  readonly exporting = this.#permissions.can("deals.export");
  /** At a node from an input: read the signal inside a computed. */
  readonly editing = computed(
    () =>
      this.#permissions.can("deals.update", { nodeId: this.teamId() })()
        .allowed,
  );
}
```

- `*canopyCan="'perm'; nodeId: id; else other"` and `CanopyPermissions.can(permission, { nodeId })` answer whether the person holds the permission at `nodeId` (walking its ancestors), or anywhere in the Environment without one. `can()` returns a signal of `{ allowed, isLoading, error }`; the same check returns the same signal.
- `allowed` is `false` while loading and on an error: nothing appears that the person cannot use.
- The browser client answers: an Environment-wide check from the token's `permissions` claim and a check at the session's organization from `org_permissions`, with no request; the other checks made together go in one request, and answers are held until the token changes. Change detection and reading a signal again ask nothing new. Never add a cache, a timer, an `effect` that re-checks, or an `HttpClient` call to the evaluate route beside it: each multiplies the requests every visitor's browser makes.
- These checks decide what renders. They never replace the API's own check: the backend authorizes every request ([node.md](node.md), [nestjs.md](nestjs.md)).

## The embedded sign-in form

`<canopy-sign-in-form>` (`CanopySignInFormComponent`, standalone, from `@canopy-io/angular/sign-in-form`; the main entry no longer exports it) draws Canopy's sign-in and sign-up screens in your page through the Direct API. It does not need `provideCanopy`; when the app also has one, pass `resume: false` for the form's page, or `provideCanopy` sends the visitor to Canopy's hosted sign-in first.

```ts
import { Component, signal } from "@angular/core";
import {
  createCanopyDirectClient,
  type DirectSessionSnapshot,
} from "@canopy-io/angular";
import { CanopySignInFormComponent } from "@canopy-io/angular/sign-in-form";

// Once, outside Angular: the rest of the app reads the session here.
const direct = createCanopyDirectClient({
  publishableKey: "pk_…",
  baseUrl: "https://auth.example.com", // the page's own site
});

@Component({
  selector: "app-sign-in",
  imports: [CanopySignInFormComponent],
  template: `
    @if (done() && session().status === "signed-in") {
      <p>Signed in as {{ session().identity?.email }}</p>
    } @else {
      <canopy-sign-in-form [client]="direct" (signedIn)="done.set(true)" />
    }
  `,
})
export class SignInPage {
  readonly direct = direct;
  readonly session = signal<DirectSessionSnapshot>(direct.getSnapshot());
  // Swap the form out on (signedIn), not on the session: after a new second
  // factor the session is signed in while the form shows the recovery codes.
  readonly done = signal(false);

  constructor() {
    direct.subscribe(() => this.session.set(direct.getSnapshot()));
    // Restores a session on a reload and gets the result of a social or SSO
    // return. The form shares this run, whichever of the two asks first.
    direct
      .start()
      .then((result) => this.done.set(result.status === "signed-in"))
      .catch(() => undefined);
  }
}
```

- Inputs: `client` (or `publishableKey` and `baseUrl`), `language`, `initialScreen`, `organization` (an organization's id to sign straight into), `appearance`, `returnUrl`; outputs `(signedIn)` and `(screenChange)`, which run change detection with or without zone.js. Change detection with the same inputs sends nothing; a new `organization` mounts the form again.
- Sign-up and accepting an invitation ask the Environment's sign-up fields, read from the Environment with nothing to configure. A sign-in whose person owes a required answer shows **Finish your profile** (`(screenChange)` emits `"finish-profile"`) and emits `(signedIn)` only once it is answered. The `start()` above shares its run with the form, so a social or SSO return held that way also lands on that screen.
- `CanopyAuth`, `CanopyPermissions`, the guard and the interceptor read the Hosted Login session, not this one: call your API with `await direct.getAccessToken()`. Your API verifies it with the Environment's id as `audience`.
- When the Environment's **Auth email links land on** is the app's origin, add routes for `verify-email`, `reset-password` and `accept-invite` that render the same form, with no `canopyAuthGuard`: it finishes the emailed link, and accepts an invitation ([choosing.md](choosing.md), "The embedded sign-in form").

## The embedded account form

`<canopy-account-form>` (`CanopyAccountFormComponent`, standalone, from `@canopy-io/angular/account-form`) draws Canopy's hosted security page in your page for the person signed in with the same Direct API client: profile, password, email, sessions, second factors, passkeys, recovery codes and linked social accounts. Put it on the app's account route without `canopyAuthGuard`, which reads the Hosted Login session. It serves only a Direct API session: an app that signs in with Hosted Login links to Canopy's hosted security page instead.

```ts
import { Component, inject } from "@angular/core";
import { Router } from "@angular/router";
import type { CanopyDirectClient } from "@canopy-io/angular";
import { CanopyAccountFormComponent } from "@canopy-io/angular/account-form";

// The one client the sign-in page signs in with, created once outside Angular.
declare const direct: CanopyDirectClient;

@Component({
  selector: "app-account",
  imports: [CanopyAccountFormComponent],
  template: `<canopy-account-form
    [client]="direct"
    (sessionEnded)="ended()"
  />`,
})
export class AccountPage {
  readonly direct = direct;
  readonly #router = inject(Router);

  /**
   * No session, or it just ended (signing out everywhere included). The form
   * says so and has no sign-in button: the page offers the way back.
   */
  ended(): void {
    void this.#router.navigate(["/sign-in"]);
  }
}
```

- Inputs: `client` (or `publishableKey` and `baseUrl`), `language`, `initialScreen` (`"security"` or `"profile"`), `appearance`, `returnUrl` (where linking a social account comes back to: one of the Environment's **Redirect URLs**); outputs `(sessionEnded)` (with `{ reason }`, `"ended"` or `"signed-out-everywhere"`) and `(screenChange)`.
- The form calls `direct.start()` itself once it has mounted, which also finishes a social account link the page came back from, so the account page does not call it. A `start()` run before the form mounts claims the link, but the form then opens without saying whether it was made.
- The **Profile** tab holds the name and the person's answers to the sign-up fields they may see, saved together from one save bar; a field the person may not edit is read-only. To read the answers yourself, `await direct.getProfile()` returns them in `profile`.

## Organizations

```ts
import { Component, inject } from "@angular/core";
import { CanopyAuth } from "@canopy-io/angular";

@Component({
  selector: "app-organization-switcher",
  template: `
    @if (!list().isLoading) {
      <select (change)="switchTo($event)">
        @for (org of list().organizations; track org.id) {
          <option
            [value]="org.id"
            [selected]="org.id === auth.organization().orgId"
          >
            {{ org.name }}
          </option>
        }
      </select>
    }
  `,
})
export class OrganizationSwitcherComponent {
  readonly auth = inject(CanopyAuth);
  readonly list = this.auth.organizationList();

  switchTo(event: Event): void {
    void this.auth.switchOrganization(
      (event.target as HTMLSelectElement).value,
    );
  }
}
```

- `organization()`: `{ orgId, orgRoles, orgScope }`, read from the access token. `switchOrganization(id)` is a sign-in round trip into that organization that comes back to the current page.
- `organizationList()`: a signal of `{ organizations, isLoading, error }`, the organizations the person belongs to, by name, each with `id`, `name`, `slug`, `roles`, `administers` and `portal_access`. Read once and held until the token changes.
- Only for an Environment with organizations on ([access-models.md](access-models.md)).

## Mistakes specific to Angular

- Creating a `CanopyBrowserClient` in a component or service beside `provideCanopy` makes a second client with its own session: inject `CANOPY_CLIENT` instead, or pass your one client as `provideCanopy({ client })`.
- A hand-written `HttpInterceptor` that adds the token to every request sends it to third parties: use `canopyAuthInterceptor` with `apiOrigins`.
- Treating `isLoading()` as signed out sends a signed-in person to Canopy on every reload; the guard already waits for `provideCanopy`'s start.
