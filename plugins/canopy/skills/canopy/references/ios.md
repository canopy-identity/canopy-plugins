# iOS app: the `Canopy` Swift package

An iPhone app signs in through Hosted Login as a **public** OAuth client: it has a client ID and no secret, opens Canopy's hosted sign-in in the system browser sheet (`ASWebAuthenticationSession`), and PKCE binds the answer to the app that asked. The Swift package `Canopy`, from the `canopy-ios` repository, runs all of it: the sheet, PKCE, the code exchange and the ID token's checks, the session in the Keychain, refresh, sign-out and permission checks. Never put the sign-in in a `WKWebView`, and never build the OAuth flow beside it.

iOS 15 or later, Swift 6 (Xcode 16 or later). The package has no dependencies.

## Set up, once per Environment

1. In the Developer Console, open **Access Control → Integrations → OAuth Clients** and click **Register OAuth Client**. Set **Client Type** to **Public** (it cannot change later) and give it a **Name**, such as `iOS app`. Under **Redirect URIs**, type the app's redirect address and click **Add URI**. Under **Post-logout redirect URLs**, type the app's sign-out address and click **Add URL**: without one, sign-out still ends the person's Canopy session, but leaves them on Canopy's signed-out page to close the sheet themselves. Under **Scopes**, tick each scope the app will ask for beyond `profile` and `email`, which start ticked (`openid` is always included): `permissions` when the app passes it in `scopes`. A scope the client does not hold is refused with `invalid_scope` before the sign-in page opens. Click **Register** and copy the **Client ID**; a public client has no secret.
2. Click the client's row: the **OAuth Client Details** drawer's **Credentials** show the **Issuer** the app is configured with, and **Edit client** changes the addresses and the scopes later. Over the API, `POST /api/v1/oauth-clients` with `"client_type": "public"`, `redirect_uris`, `post_logout_redirect_uris` and `scopes` registers the same client in one call.

The addresses are matched exactly, with no wildcards:

- **A private-use scheme** in reverse-domain form, a colon and a single slash: `com.example.app:/callback` for the sign-in, `com.example.app:/signed-out` for sign-out. Use a domain you control, such as the bundle identifier, so no other app receives the answer. The scheme takes letters, digits, `+`, `-` and `.` only: leave out an underscore. It needs no `Info.plist` entry: the browser sheet receives the answer on that scheme itself.
- **An `https` address** on a domain associated with the app (a universal link). On the Environment's custom auth domain Canopy hosts the address and the file that verifies it: `https://auth.example.com/app/<client_id>/callback` for the sign-in, `https://auth.example.com/app/<client_id>/signed-out` for sign-out ("A verified link on a custom auth domain" below). The sheet can return to an `https` address only on iOS 17.4 and later; earlier, the client throws `CanopyError.unsupportedRedirectURI`.

Which one: when the Environment has an active custom auth domain and the app's minimum deployment target is iOS 17.4 or later, use the `https` address. iOS hands it only to the app the domain names, where any app on the phone can claim a private-use scheme. Otherwise use the private-use scheme, which works on every Environment and every iOS the package supports.

## A verified link on a custom auth domain

For an Environment whose custom auth domain is **Active** (**Access Control → Integrations → Custom Auth Domain**), here `auth.example.com`:

1. Name the app on its client. Click the client's row, click **Edit client**, and fill in the **Phone app** group: **iOS team ID** (the Apple developer team that signs the app: ten capital letters and digits) and **iOS bundle ID**. Over the API, `ios_app` with `team_id` and `bundle_id`, on `POST /api/v1/oauth-clients` or `PATCH /api/v1/oauth-clients/:id`. Only a public client may name an app.
2. Register `https://auth.example.com/app/<client_id>/callback` under **Redirect URIs** and `https://auth.example.com/app/<client_id>/signed-out` under **Post-logout redirect URLs**, with the client's own **Client ID** in the path. Click **Save Changes**.
3. In Xcode, add the **Associated Domains** capability to the app target (**Signing & Capabilities**) with two entries, which become the target's entitlements:

```text
applinks:auth.example.com
webcredentials:auth.example.com
```

4. Configure the client with the domain as its issuer and the two addresses:

```swift
import Canopy
import Foundation

// On a custom auth domain the issuer is the domain itself, and the app
// returns on a verified link under /app/<client_id>/.
let canopy = CanopyClient(
  issuer: URL(string: "https://auth.example.com")!,
  clientID: "<public client_id>",
  redirectURI: URL(string: "https://auth.example.com/app/<public client_id>/callback")!,
  postLogoutRedirectURI: URL(string: "https://auth.example.com/app/<public client_id>/signed-out")!
)
```

- Canopy serves `https://auth.example.com/.well-known/apple-app-site-association` from what the Environment's public clients name: each app under `applinks`, with its own client's path `/app/<client_id>/*` and no other, and under `webcredentials`. A change to a client reaches the file within a minute; Apple fetches the file through its own servers, so a phone follows on Apple's schedule.
- Nothing is served under `/app/<client_id>/`: iOS hands an address there to the app instead of loading it. Every other page of the domain, the hosted sign-in included, still opens in the sheet.
- Canopy serves the file on a custom auth domain only. An `https` address on Canopy's own sign-in host (`auth.canopy-io.com`) verifies for no app: an Environment without a custom auth domain uses the private-use scheme.
- An `https` address on another domain of yours, such as `https://app.example.com/callback`, works the same way when that domain hosts its own `apple-app-site-association` file naming the app.

## Install

Add the package by its repository address at an exact version. In Xcode, **File > Add Package Dependencies** with `https://github.com/canopy-identity/canopy-ios` and the **Exact Version** rule, then add the product `Canopy` to the app target. In a `Package.swift`:

```text
.package(url: "https://github.com/canopy-identity/canopy-ios", exact: "0.3.0")

.product(name: "Canopy", package: "canopy-ios")
```

## The client and the session

Create one `CanopyClient` when the app starts and keep it for the app's life. Every method is `async` and may be called from any task.

```swift
import Canopy
import Foundation

// One client for the app's life. The issuer is the Environment's: the OAuth
// client's drawer, Credentials → Issuer (or your custom auth domain).
let canopy = CanopyClient(
  issuer: URL(string: "https://auth.canopy-io.com/environments/<environment_id>")!,
  clientID: "<public client_id>",
  redirectURI: URL(string: "com.example.app:/callback")!,
  postLogoutRedirectURI: URL(string: "com.example.app:/signed-out")!,
  onSessionEnd: { error in
    // Canopy refused a refresh: the session's lifetime ran out or it was
    // revoked. Called once, off the main actor; the snapshot already reads
    // signed out, so the screen follows changes(). Clear what the app keeps
    // for this person here.
    Task { @MainActor in clearPersonalData() }
  }
)

@MainActor func clearPersonalData() {}
```

The view model reads the session at launch and again each time `changes()` yields: a sign-in, a refresh, the end of the session, or a permission or organization answer arriving. Nothing polls.

```swift
import Canopy
import SwiftUI

@MainActor
final class SessionModel: ObservableObject {
  let canopy: CanopyClient
  @Published private(set) var snapshot: SessionSnapshot?
  @Published private(set) var message: String?

  init(canopy: CanopyClient) {
    self.canopy = canopy
  }

  /// At launch: read the session kept from the last run, then follow it.
  func start() async {
    // Subscribe before reading, so no change between the two is missed.
    let changes = await canopy.changes()

    do {
      try await canopy.restoreSession()
    } catch {
      // The Keychain could not be read (before the device's first unlock).
      // The status stays loading; the next call that needs a token reads again.
    }

    snapshot = await canopy.getSnapshot()

    for await _ in changes {
      snapshot = await canopy.getSnapshot()
    }
  }

  func signIn() async {
    message = nil

    do {
      try await canopy.signIn()
    } catch is CancellationError {
      // The person closed the sheet: nothing to report.
    } catch CanopyError.unreachable {
      message = "Canopy could not be reached. Check the connection and try again."
    } catch let error as CanopyError {
      // Canopy refused, or the answer failed its checks. Branch on code, never
      // on the description, which is for logs.
      message = "Sign-in failed (\(error.code ?? "unsupported redirect"))."
    } catch {
      message = "Sign-in failed."
    }
  }

  func signOut() async {
    do {
      // Forgets the session even when a later step fails.
      try await canopy.signOut()
    } catch {
      // Only a failure before the session was forgotten (Canopy could not be
      // reached) leaves the person signed in.
      if await canopy.isSignedIn() {
        message = "Could not sign out. Check the connection and try again."
      }
    }
  }
}

struct RootView: View {
  @StateObject var model: SessionModel

  var body: some View {
    Group {
      switch model.snapshot?.status {
      case .signedIn:
        VStack {
          Text(model.snapshot?.claims?.email ?? "Signed in")
          Button("Sign out") { Task { await model.signOut() } }

          if let message = model.message {
            Text(message)
          }
        }
      case .signedOut:
        VStack {
          Button("Sign in") { Task { await model.signIn() } }

          if let message = model.message {
            Text(message)
          }
        }
      default:
        // Loading: neither button, so the sign-in button does not flash.
        ProgressView()
      }
    }
    .task { await model.start() }
  }
}
```

- `getSnapshot()` is `{ status, claims, error }`: `status` is `.loading` until `restoreSession()`, the first call that needs a token, or a sign-in has read the Keychain, then `.signedIn` or `.signedOut`. `claims` is the ID token's (`subject`, `email`, `name`, `organizationID`, `organizationRoles`, `authenticationMethods`); `claims.decode(MyClaims.self)` reads the Environment's custom claims into a type of your own. Show them; never authorize from them.
- `signIn(SignInOptions(...))` takes `prompt: .login` (always show the form; a browser already signed in to Canopy otherwise comes back with no form) or `prompt: .silent` (no page at all: it sends `prompt=none`, and answers `login_required` when the person has to sign in), `organization:` (an organization's id), `loginHint:` (an email for the form) and `uiLocales:` (your app's language, `"es"`, so the hosted pages match it).
- iOS asks the person to allow the app to use the sign-in host before the sheet opens, at sign-in and again at sign-out. That prompt is the system's; the app cannot remove it.
- `scopes` defaults to `openid`, `profile` and `email`. Add `"permissions"` only when the OAuth client's **Scopes** include it: a client created with the defaults refuses any other scope with `invalid_scope`, and nobody can sign in. Every permission check works without it, asked from the API instead of answered by the token.

## Calling your API

```swift
import Canopy
import Foundation

struct SignedOut: Error {}

/// Every call to your API asks for a token, refreshed first when it is within
/// 60 seconds of expiring. Never keep the token in a property or storage.
func loadProjects(_ canopy: CanopyClient) async throws -> Data {
  guard let token = try await canopy.getAccessToken() else {
    throw SignedOut()
  }

  var request = URLRequest(url: URL(string: "https://api.example.com/projects")!)
  request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

  let (data, _) = try await URLSession.shared.data(for: request)

  return data
}
```

- `getAccessToken()` answers `nil` when nobody is signed in or the session has ended. Calls made at the same time share one refresh, so the rotated refresh token is never presented twice. A refresh that could not finish (no network, a server fault, a rate limit) throws and keeps the session; the next call tries again.
- Your API verifies the token like any Hosted Login token: `TokenVerifier` with `audience` set to this client's `client_id` ([node.md](node.md)), and authorizes every request.
- `getAccessTokenClaims()` reads the access token's claims (`permissions`, `organizationID`, `organizationPermissions`) for display only: the app cannot check the token's signature.

## Show only what the person may do

```swift
import Canopy
import SwiftUI

/// Edit appears only for someone who holds projects.edit at this project's
/// node, and follows the session: a refresh, a new organization, a sign-out.
struct EditButton: View {
  let canopy: CanopyClient
  let nodeID: String
  @State private var allowed = false

  var body: some View {
    Group {
      if allowed {
        Button("Edit") {}
      }
    }
    .task(id: nodeID) {
      let changes = await canopy.changes()

      allowed = await holds()

      for await _ in changes {
        // A held answer comes back with no request.
        allowed = await holds()
      }
    }
  }

  private func holds() async -> Bool {
    // A failed check is false too: nothing appears that the person cannot use.
    (try? await canopy.checkPermission("projects.edit", nodeID: nodeID)) ?? false
  }
}
```

- `checkPermission(_:nodeID:)` asks whether the person holds the permission at that node (walking its ancestors), or anywhere in the Environment without `nodeID`. With the `permissions` scope the access token answers an Environment-wide check (`permissions`) and a check at the session's organization (`org_permissions`) at once, with no request; the rest go to `POST /v1/identity/auth/me/permissions/evaluate`.
- Every check asked within 8 milliseconds of the first, from any task, goes in one request (up to 100 checks), so the views of one screen share it. Each answer is held until the token is refreshed, the organization changes or the person signs out; a failed check is held 30 seconds, or as long as `Retry-After` says, before it is asked again. Never add a cache, a timer or a re-check of your own beside it: each multiplies the requests every person's phone makes.
- `getPermissionState(_:nodeID:)` reads what is held without asking: `.loading`, `.allowed`, `.denied(reason:)` or `.error(_)`. Show a gated control only on `.allowed`. `listPermissions()` returns every key the person holds anywhere.
- These checks decide what a screen shows. They never authorize: a permission removed meanwhile can leave a control showing until the next refresh, about 15 minutes, and your API still checks every request ([node.md](node.md), [nestjs.md](nestjs.md)).

A `List` or `LazyVStack` builds its rows as they scroll into view, on different frames, so rows that each ask can fall outside one window and send a request each. Ask for every row in one call when the data arrives:

```swift
import Canopy
import SwiftUI

struct Project: Identifiable, Sendable {
  let id: String
  let name: String
  let nodeID: String
}

struct ProjectList: View {
  let canopy: CanopyClient
  let projects: [Project]
  @State private var editable: Set<String> = []

  var body: some View {
    List(projects) { project in
      HStack {
        Text(project.name)

        if editable.contains(project.id) {
          Button("Edit") {}
        }
      }
    }
    .task(id: projects.map(\.id)) {
      // One request for the whole list, answered in the checks' order.
      let checks = projects.map { PermissionCheck("projects.edit", nodeID: $0.nodeID) }
      let answers = (try? await canopy.checkPermissions(checks)) ?? []

      editable = Set(zip(projects, answers).filter { $0.1 }.map { $0.0.id })
    }
  }
}
```

A row built later can read its answer with `getPermissionState`, which asks nothing.

## Organizations

For an Environment with organizations on ([access-models.md](access-models.md)):

```swift
import Canopy
import SwiftUI

struct OrganizationSwitcher: View {
  let canopy: CanopyClient
  @State private var organizations: [Organization] = []
  @State private var current: String?

  var body: some View {
    List(organizations) { organization in
      Button {
        // A sign-in round trip into that organization; its answer replaces
        // the session, and changes() yields.
        Task { try? await canopy.signIn(SignInOptions(organization: organization.id)) }
      } label: {
        HStack {
          Text(organization.name)

          if organization.id == current {
            Image(systemName: "checkmark")
          }
        }
      }
    }
    .task {
      current = await canopy.getClaims()?.organizationID
      organizations = (try? await canopy.listOrganizations()) ?? []
    }
  }
}
```

`listOrganizations()` returns the organizations the person belongs to (`id`, `name`, `slug`, `roles`, `administers`, `portalAccess`), read once and held like a permission answer; `getOrganizationsState()` reads it without asking. There is no other way to switch: signing in again with `SignInOptions(organization:)` is the switch.

## What the package does, so the app does not

- Keeps the session in the Keychain, readable after the device's first unlock and never moved to another device (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`). Never copy a token out of it into `UserDefaults`, a file, Core Data or your own Keychain item. `tokenStore:` replaces the store; `InMemoryTokenStore()` keeps nothing between launches.
- Checks the answer's `state` and the ID token's issuer, audience, nonce and expiry before keeping anything.
- Refreshes the access token when it is within 60 seconds of expiring, one refresh at a time.
- Ends the session on its own only when Canopy refuses a refresh, and calls `onSessionEnd` once; a refresh that could not finish ends nothing.
- Signs out of both halves: `signOut()` forgets the session, revokes its refresh token, then opens Canopy's end-session page in the sheet with the ID token as the hint, so the next sign-in asks for the person again. Clearing the app's own state instead leaves the person's Canopy session in the browser, and the next sign-in comes straight back with no form.
- Batches permission checks and holds their answers, and the organizations list, until the token changes.

## How long a session lasts

A public client's session ends a fixed time after sign-in, however often it refreshes: 30 days by default, set per Environment as **Public app session lifetime** on the **Tokens** tab of **Tokens & Keys**. Then the next refresh answers `invalid_grant`, `getAccessToken()` answers `nil`, `onSessionEnd` fires and the snapshot reads `.signedOut` with that error: show the sign-in screen.

## Errors

- `CancellationError`: the person closed the sheet. Not an error to show: leave the sign-in button where it was. Closing the sheet at sign-out ends nothing more; the session was already forgotten.
- `CanopyError.refused(code:description:status:retryAfterSeconds:)`: Canopy answered and refused, or the client refused what it was handed. Branch on `error.code`: an OAuth error (`invalid_grant`, `invalid_scope`, `login_required`), the API's code (`request.rate_limited`, with `retryAfterSeconds`), or the client's own (`state_mismatch`: the answer was for a sign-in this client did not start; `invalid_token`: the ID token failed its checks; `invalid_issuer`: the discovery document cannot be used, so check the issuer; `server_error`; `session_changed`: the person signed out while a sign-in or refresh was finishing, and nothing was kept). `error.needsSignIn` is true for `login_required`, `interaction_required` and `consent_required`, the answers to a `prompt: .silent` sign-in that needs the person: show the sign-in button, never retry silently. The case is `.silent`, never `.none`: `prompt: .none` is Swift's own "no value" for an optional, so no `prompt` is sent and the form shows.
- `CanopyError.unreachable(url:reason:)`: no answer could be read (no network, or an answer that did not decode). Nothing changed; offer to try again.
- `CanopyError.unsupportedRedirectURI(_)`: the redirect or post-logout address cannot receive an answer on this device: an `https` address before iOS 17.4, or an `http` one. Use a private-use scheme, or raise the app's minimum deployment target to iOS 17.4 for a verified link.
- `KeychainTokenStore.Failure` (with the `OSStatus`) from `restoreSession()`: the Keychain could not be read, for example `errSecInteractionNotAllowed` before the device's first unlock. The session stays unread and loading.
