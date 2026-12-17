# iOS app: the `Canopy` Swift package

An iPhone app signs in through Hosted Login as a **public** OAuth client: it has a client ID and no secret, opens Canopy's hosted sign-in in the system browser sheet (`ASWebAuthenticationSession`), and PKCE binds the answer to the app that asked. The Swift package `Canopy`, from the `canopy-ios` repository, runs all of it: the sheet, PKCE, the code exchange and the ID token's checks, the session in the Keychain, refresh, sign-out and permission checks. Never put the sign-in in a `WKWebView`, and never build the OAuth flow beside it.

The package also signs a person in inside the app, with no browser: `CanopyDirectClient` on Canopy's Direct API with a publishable key marked native, and the `CanopyUI` library's embedded sign-in form (`CanopySignInView`) and account form (`CanopyAccountView`) drawn over it ("Sign-in inside the app: the embedded forms" below). [choosing.md](choosing.md), "Phone apps", says when to take which. Never draw the sign-in screens or call `/v1/identity/auth/*` by hand when the form does it.

iOS 15 or later, Swift 6 (Xcode 16 or later). The package has no dependencies.

## Set up, once per Environment

1. In the Developer Console, open **Access Control → Integrations → OAuth Clients** and click **Register OAuth Client**. Set **Client Type** to **Public** (it cannot change later) and give it a **Name**, such as `iOS app`. Under **Redirect URIs**, type the app's redirect address and click **Add URI**. Under **Post-logout redirect URLs**, type the app's sign-out address and click **Add URL**: without one, sign-out still ends the person's Canopy session, but leaves them on Canopy's signed-out page to close the sheet themselves. Under **Scopes**, tick each scope the app will ask for beyond `profile` and `email`, which start ticked (`openid` is always included): `permissions` when the app passes it in `scopes`. A scope the client does not hold is refused with `invalid_scope` before the sign-in page opens. Click **Register** and copy the **Client ID**; a public client has no secret.
2. Click the client's row: the **OAuth Client Details** drawer's **Credentials** show the **Issuer** the app is configured with, and **Edit client** changes the addresses and the scopes later. Over the API, `POST /api/v1/oauth-clients` with `"client_type": "public"`, `redirect_uris`, `post_logout_redirect_uris` and `scopes` registers the same client in one call.

The addresses are matched exactly, with no wildcards:

- **A private-use scheme** in reverse-domain form, a colon and a single slash: `com.example.app:/callback` for the sign-in, `com.example.app:/signed-out` for sign-out. Use a domain you control, such as the bundle identifier. A scheme is not reserved for one app: another app on the phone can declare the same scheme and receive the answer. PKCE binds each sign-in to the app that started it, so that other app cannot sign in with the answer, though it can keep it from reaching your app. The scheme takes letters, digits, `+`, `-` and `.` only: leave out an underscore. It needs no `Info.plist` entry: the browser sheet receives the answer on that scheme itself.
- **An `https` address** on a domain associated with the app (a universal link). On the Environment's custom auth domain Canopy hosts the address and the file that verifies it: `https://auth.example.com/app/<client_id>/callback` for the sign-in, `https://auth.example.com/app/<client_id>/signed-out` for sign-out ("A verified link on a custom auth domain" below). The sheet can return to an `https` address only on iOS 17.4 and later; earlier, the client throws `CanopyError.unsupportedRedirectURI`.

Which one: when the Environment has an active custom auth domain and the app's minimum deployment target is iOS 17.4 or later, use the `https` address. iOS hands it only to the app the domain names, where any app on the phone can claim a private-use scheme, so it is the stronger address. Otherwise use the private-use scheme, which works on every Environment and every iOS the package supports.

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

Add the package by its repository address at an exact version. In Xcode, **File > Add Package Dependencies** with `https://github.com/canopy-identity/canopy-ios` and the **Exact Version** rule, then add the product `Canopy` to the app target, and the product `CanopyUI` too for the embedded forms. In a `Package.swift`:

```text
.package(url: "https://github.com/canopy-identity/canopy-ios", exact: "0.5.0")

.product(name: "Canopy", package: "canopy-ios")
// Only for the embedded sign-in and account forms:
.product(name: "CanopyUI", package: "canopy-ios")
```

An app that signs in through Hosted Login, or draws its own form on `CanopyDirectClient`, leaves `CanopyUI` out and compiles none of it.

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
      // Forgets the session first: the person is signed out of the app
      // whatever fails after.
      try await canopy.signOut()
    } catch CanopyError.unreachable {
      // Canopy could not be told, so the session may still stand there.
      message = "Signed out of this app, but Canopy could not be reached."
    } catch {
      // Any other failure also comes after the session was forgotten, such
      // as the Keychain failing to delete it: the person is signed out, and
      // the next launch starts signed out.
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
- Signs out of both halves: `signOut()` forgets the session, revokes its refresh token, then opens Canopy's end-session page in the sheet with the ID token as the hint, so the next sign-in asks for the person again. The session is forgotten first, so the person is signed out of the app even with no network, and a sign-in or refresh that finishes after the sign-out keeps nothing. `signOut()` throws `CanopyError.unreachable` when the discovery document cannot be read, or when the revocation got no answer and the sheet was closed before it came back on `postLogoutRedirectURI`: the session may then still stand at Canopy. Without a `postLogoutRedirectURI`, closing the sheet is how it ends, so the app cannot be told whether Canopy ended the session. When the Keychain cannot delete the session, `signOut()` throws `KeychainTokenStore.Failure` once every other step is done; the next launch starts signed out. A thrown `signOut()` never leaves the person signed in to the app: never show it as "still signed in" or offer to sign out again. Clearing the app's own state instead leaves the person's Canopy session in the browser, and the next sign-in comes straight back with no form.
- Batches permission checks and holds their answers, and the organizations list, until the token changes.

## How long a session lasts

A public client's session ends a fixed time after sign-in, however often it refreshes: 30 days by default, set per Environment as **Public app session lifetime** on the **Tokens** tab of **Tokens & Keys**. Then the next refresh answers `invalid_grant`, `getAccessToken()` answers `nil`, `onSessionEnd` fires and the snapshot reads `.signedOut` with that error: show the sign-in screen.

## Errors

- `CancellationError`: the person closed the sheet. Not an error to show: leave the sign-in button where it was. Closing the sheet at sign-out is not this error: the session was already forgotten, and `signOut()` returns, or throws the unreachable error described above.
- `CanopyError.refused(code:description:status:retryAfterSeconds:)`: Canopy answered and refused, or the client refused what it was handed. Branch on `error.code`: an OAuth error (`invalid_grant`, `invalid_scope`, `login_required`), the API's code (`request.rate_limited`, with `retryAfterSeconds`), or the client's own (`state_mismatch`: the answer was for a sign-in this client did not start; `invalid_token`: the ID token failed its checks; `invalid_issuer`: the discovery document cannot be used, so check the issuer; `server_error`; `session_changed`: the person signed out while a sign-in or refresh was finishing, and nothing was kept). `error.needsSignIn` is true for `login_required`, `interaction_required` and `consent_required`, the answers to a `prompt: .silent` sign-in that needs the person: show the sign-in button, never retry silently. The case is `.silent`, never `.none`: `prompt: .none` is Swift's own "no value" for an optional, so no `prompt` is sent and the form shows.
- `CanopyError.unreachable(url:reason:)`: no answer could be read (no network, an answer that did not decode, or a redirect). No request follows a redirect: `reason` names the origin it pointed to, and the `issuer` or `baseURL` must be set to that final address. A refresh that meets one keeps the session. Outside `signOut()` nothing changed: offer to try again. From `signOut()`, the person is already signed out of the app.
- `CanopyError.unsupportedRedirectURI(_)`: the redirect or post-logout address cannot receive an answer on this device: an `https` address before iOS 17.4, or an `http` one. Use a private-use scheme, or raise the app's minimum deployment target to iOS 17.4 for a verified link.
- `KeychainTokenStore.Failure` (with the `OSStatus`) from `restoreSession()`: the Keychain could not be read, for example `errSecInteractionNotAllowed` before the device's first unlock. The session stays unread and loading.

## Sign-in inside the app: the embedded forms

`CanopyUI` draws Canopy's sign-in and account screens with SwiftUI, in the Environment's look, wording and languages, over a `CanopyDirectClient`: signing in by password, emailed code, passkey, single sign-on or a social provider, signing up with the Environment's sign-up fields, verifying the address, resetting the password, a second factor and setting one up, recovery codes, **Finish your profile**, and invitations. Where the Environment requires a CAPTCHA, the form solves it on the device. It reads the Environment's configuration, wording and look at run time, so a change saved in the Developer Console reaches the app with no release.

### Set up, once per Environment

1. A publishable key marked native: **Access Control → Integrations → Publishable Keys**, **Create Key**, **Used by** set to **Native**. A native key's session returns the refresh token in the response body, which the client keeps in the Keychain. The key is not a secret.
2. For single sign-on and social sign-in (and linking a social account in the account form): a return address on the app's own scheme, such as `com.example.app:/sso`, under **Redirect URLs** (**Tenant → Authentication**, the **Allowed URLs** tab), passed to the form as `returnURL`. Without it those buttons are absent. They open the browser sheet; closing it returns to the same screen. Another app can claim the same scheme and receive the return, but each start carries a PKCE challenge that only this client's verifier answers, so that app cannot sign in with it, though it can keep it from reaching your app. An `https` return address on a domain associated with the app (a universal link) cannot be claimed by another app, so it is the stronger return address where the device supports it.
3. For passkeys: "Passkeys in the form" below.
4. The app's API verifies the form's access tokens with the Environment's id as `audience`: a Direct API token's `aud` is the Environment's id, never a client id. An API that also takes the app's Hosted Login tokens lists both, `[clientId, environmentId]` ([node.md](node.md)).

### The client and the sign-in form

```swift
import Canopy
import CanopyUI
import SwiftUI

// One client for the app's life, with the native publishable key and the
// Direct API's address: Canopy's, or your custom auth domain.
let direct = CanopyDirectClient(
  publishableKey: "<native publishable key>",
  baseURL: URL(string: "https://auth.canopy-io.com")!,
  onSessionEnd: { _ in
    // Canopy refused a refresh or the session was revoked. The snapshot
    // already reads signed out, and the screen follows changes().
  }
)

@MainActor
final class DirectSessionModel: ObservableObject {
  @Published private(set) var snapshot: SessionSnapshot?

  /// At launch: trade the refresh token kept from the last run, then follow
  /// the session.
  func start() async {
    let changes = await direct.changes()

    do {
      _ = try await direct.start()
    } catch {
      // The restore could not finish (no answer, or the Keychain before the
      // first unlock). Nothing is settled; the next call that needs a token
      // tries again.
    }

    snapshot = await direct.getSnapshot()

    for await _ in changes {
      snapshot = await direct.getSnapshot()
    }
  }
}

struct DirectRootView: View {
  @StateObject var model = DirectSessionModel()

  var body: some View {
    Group {
      switch model.snapshot?.status {
      case .signedIn:
        // A Direct API session names the person in identity. Its claims is nil.
        Text(model.snapshot?.identity?.email ?? "Signed in")
      case .signedOut:
        SignInButton(client: direct)
      default:
        ProgressView()
      }
    }
    .task { await model.start() }
  }
}

struct SignInButton: View {
  let client: CanopyDirectClient
  @State private var signingIn = false

  var body: some View {
    Button("Sign in") { signingIn = true }
      .sheet(isPresented: $signingIn) {
        CanopySignInView(
          client: client,
          options: CanopySignInOptions(
            returnURL: URL(string: "com.example.app:/sso"),
            showsCancel: true
          ),
          appearance: CanopyFormAppearance(accent: CanopyColorPair(.indigo), controlRadius: 10)
        ) { outcome in
          switch outcome {
          case .signedIn, .cancelled:
            // The session is the client's: nothing to store.
            signingIn = false
          case .failed:
            // The form could not load, and shows a way to try again.
            break
          }
        }
      }
  }
}
```

- Show the person from `snapshot.identity` (`identity?.email`). A Direct API session's `claims` is `nil`, so an app moving from `CanopyClient` replaces every `claims` read with `identity`.
- `CanopyDirectClient(publishableKey:baseURL:tokenStore:presentationAnchor:onSessionEnd:)`: `baseURL` is `https://auth.canopy-io.com` or the Environment's custom auth domain. `start()` answers `.step(.signedIn(...))` or `.signedOut`; given the address a single sign-on, social sign-in or account link returned to, `start(url:)` finishes it.
- `CanopySignInView(client:start:options:appearance:onOutcome:)`. `start` is `.signIn` (the default), `.signUp`, or `.link(url)` for an emailed link ("Emailed links" below); changing it starts the form over there.
- `CanopySignInOptions` sets `language` (else the device's first language the Environment offers, else its default), `organization` (an organization's id to sign straight into), `returnURL`, `showsCancel` (a **Cancel** for a sheet) and `onScreenChange` (each `CanopySignInScreen`, such as `.login`, `.mfaChallenge` or `.finishProfile`).
- `onOutcome` is called on the main actor with `.signedIn(identity:mfaEnrollmentPending:)` once a session is open, `.cancelled` when the person taps **Cancel**, or `.failed(error)` when the form could not load the Environment's configuration, wording or look. Every other refusal is shown inside the form: show none of your own.
- The form fills the space it is given, draws its own background, scrolls and never dismisses itself: the app moves on from `onOutcome`. In UIKit, `CanopySignInViewController` is the same form in a hosting controller, with the same parameters.
- The branding's support, terms and privacy links and the attribution mark are drawn under the form; its notice and footer content are not. Put what they say on your own screen around the form.

### The session

The form's session is the client's, on the same session layer as `CanopyClient`: the refresh token in the Keychain (after first unlock, this device only), the access token in memory, refreshed within 60 seconds of expiring, one refresh at a time. `getAccessToken()`, `refresh()`, `getSnapshot()`, `changes()`, `getAccessTokenClaims()`, the permission checks (`checkPermission`, `checkPermissions`, `getPermissionState`, `listPermissions`) and `listOrganizations()` answer as they do on `CanopyClient` (the sections above). The differences:

- The snapshot names the person in `identity` (`DirectIdentity`: `id`, `email`, `firstName`, `lastName`), and `getIdentity()` reads it; `claims` is for a Hosted Login session.
- `switchOrganization(_:)` moves the session into another organization, with no browser.
- `signOut()` forgets the session, then asks Canopy to end it, with no browser page. Whatever Canopy answers, the person is signed out here. Only no answer at all throws (`CanopyError.unreachable`), since the session may still stand at Canopy; when the Keychain cannot delete the session, it throws `KeychainTokenStore.Failure` once Canopy has answered, and the next launch starts signed out.
- A `CanopyClient` does not read this session, nor this client the Hosted Login one: each keeps its own. Read the session from the client that signed the person in.
- Beyond the Hosted Login codes, a refusal's `code` can be `session_revoked`, `login_required`, `captcha_unsupported`, `passkey_cancelled` (the person dismissed the system's prompt, or holds no key that answers: show nothing) or `passkey_failed` (the device cannot run it).

### Emailed links

Verification, password-reset and invitation emails open Canopy's hosted pages unless the Environment's **Auth email links land on** (**Tenant → Authentication**, the **Allowed URLs** tab) is an origin the app claims as a universal link. Then they link to `/verify-email`, `/reset-password` and `/accept-invite` on that origin with `?token=`, and the app passes the URL it was opened with (`onOpenURL`) to the form as `start: .link(url)`; the form tells the three apart by the path's last segment. Handle all three before changing the setting. A forgotten password started in the form is reset with an emailed code, with no link.

### Appearance

The form wears the Environment's branding, read as values (`getTheme()`: colors for both looks, fonts by family, corner radius, card, logo). The hosted pages' **Custom CSS**, **Page Template**, header, notice and footer content and background images never reach it. `CanopyFormAppearance` lays the app's values over the Environment's look: `colorScheme` (force `.light` or `.dark`), `accent`, `buttonText`, `background`, `surface` and `text` (each a `CanopyColorPair`, one color or `light:dark:`), `controlRadius` and `cardRadius` in points, `headingFontFamily` and `bodyFontFamily` (families the app bundles; Canopy sends no font files), and a `logo` image. A value left `nil` keeps the Environment's.

### Passkeys in the form

With a native key, every passkey call runs under the domain iOS trusts the app with, and Canopy accepts an answer only from the Environment's own apps:

1. A relying party a phone can use: the Environment's **Relying-party id**, once its domain serves `/.well-known/apple-app-site-association` naming the app under `webcredentials` and **Use this domain for passkeys in phone apps** is turned on beside it (**Phone app files** under **Passkey relying party** shows what to serve); otherwise the Environment's active custom auth domain, which serves the file itself. With neither, the app has no passkeys.
2. The app named on an active public OAuth client: **Phone app**, **iOS team ID** and **iOS bundle ID** (`ios_app` over the API).
3. `webcredentials:<that domain>` in the app's **Associated Domains**. Without it the system refuses every prompt (`passkey_failed`).

`getConfig().nativePasskeysAvailable` is `true` once 1 and 2 hold. The form shows **Sign in with a passkey**, the passkeys above the email field's keyboard and adding a sign-in passkey only while it is `true` and the device runs iOS 16 or later; a security key as a second factor works on iOS 15 too. Otherwise those controls are absent. A form of your own checks the same: while it is `false`, every passkey call is refused with `403 auth.native_passkeys_unavailable`. A passkey made for another domain, such as one made on the hosted pages on Canopy's own address, is not offered in the app.

### The account form

`CanopyAccountView` is the person's own security settings and profile for someone signed in on a `CanopyDirectClient`: the address (changed with a code sent to the new one), the password, sign-in passkeys, linked social accounts, second factors and recovery codes, sessions and trusted devices, and **Profile** with the sign-up fields they may see. It asks **Verify it's you** before each change that needs it, and saves the profile with its version. A person signed in through Hosted Login is sent to Canopy's hosted security page instead.

```swift
import Canopy
import CanopyUI
import SwiftUI

struct AccountScreen: View {
  let client: CanopyDirectClient
  let showSignIn: () -> Void

  var body: some View {
    CanopyAccountView(
      client: client,
      options: CanopyAccountOptions(returnURL: URL(string: "com.example.app:/sso"))
    ) { _ in
      // .sessionEnded or .signedOutEverywhere: the form says so and goes
      // nowhere, so the app moves on.
      showSignIn()
    }
  }
}
```

- `CanopyAccountOptions` sets `language`, `initialScreen` (`.security`, the default, or `.profile`), `returnURL` (without it no provider is offered to link) and `onScreenChange`. `appearance` is the sign-in form's `CanopyFormAppearance`.
- `onOutcome` is called once, on the main actor: `.sessionEnded` when there is no session or it ends while the form is open, `.signedOutEverywhere` when the person signs out everywhere with this device included. Every other refusal stays inside the form. There is no **Cancel**: the app shows it where it likes and takes it away. In UIKit, `CanopyAccountViewController`.

### A form of your own

An app that must draw its own screens calls `CanopyDirectClient` and never the routes: `signInWithPassword`, `signInWithEmailCode` (after `requestEmailCode`), `signInWithPasskey` and `signUp` each answer a `SignInStep` (`signInWithSso` and `signInWithSocial` open the browser sheet and answer a `DirectSignInResult`, whose `.step` holds one), and a `switch` over it needs every case: `.signedIn`, `.mfaRequired` (`verifyMfaCode`, `verifyMfaWebAuthn`), `.mfaEnrollmentRequired` (`enrollTotp`, `enrollWebAuthn`), `.profileCompletionRequired` (`completeProfile`; no session until it answers) and `.verifyEmail`. `getConfig()` says which ways in to offer, `solveCaptcha()` answers a required CAPTCHA, and a refusal's `signupFieldProblems` names each refused field. The account screens use `getProfile`, `updateProfile`, `getSecurity`, the `stepUpWith…` calls and the rest; the client holds a step-up proof in memory only.
