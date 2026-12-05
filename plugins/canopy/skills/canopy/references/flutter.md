# Flutter app: `canopy_flutter`

A Flutter app on iOS and Android signs in through Hosted Login as a **public** OAuth client: it has a client ID and no secret, opens Canopy's hosted sign-in in the system browser (the browser sheet on iOS, a Custom Tab on Android), and PKCE binds the answer to the app that asked. The plugin `canopy_flutter`, from pub.dev, runs all of it over Canopy's native SDK for each platform ([ios.md](ios.md), [android.md](android.md)), which keeps the session and the tokens. Dart receives the access token only when it asks with `getAccessToken()`; the refresh token and the ID token never leave the native side. Never put the sign-in in a web view, and never build the OAuth flow beside it.

Flutter 3.50.1 or later (Dart 3.14), iOS 15 or later, Android 7.0 (API level 24) or later. The Dart package depends on nothing beyond the Flutter SDK; installing it adds the native SDKs to the app.

## Set up, once per Environment

1. In the Developer Console, open **Access Control → Integrations → OAuth Clients** and click **Register OAuth Client**. Set **Client Type** to **Public** (it cannot change later) and give it a **Name**, such as `Mobile app`. Under **Redirect URIs**, type the app's redirect address and click **Add URI**. Under **Post-logout redirect URLs**, type the app's sign-out address and click **Add URL**: without one, sign-out still ends the person's Canopy session, but leaves them on Canopy's signed-out page to close the browser themselves. Under **Scopes**, tick each scope the app will ask for beyond `profile` and `email`, which start ticked (`openid` is always included): `permissions` when the app passes it in `scopes`. A scope the client does not hold is refused with `invalid_scope` before the sign-in page opens. Click **Register** and copy the **Client ID**; a public client has no secret.
2. Click the client's row: the **OAuth Client Details** drawer's **Credentials** show the **Issuer** the app is configured with, and **Edit client** changes the addresses and the scopes later. Over the API, `POST /api/v1/oauth-clients` with `"client_type": "public"`, `redirect_uris`, `post_logout_redirect_uris` and `scopes` registers the same client in one call.

One client and one pair of addresses serve both platforms, matched exactly, with no wildcards:

- **A private-use scheme** in reverse-domain form, a colon and a single slash: `com.example.app:/callback` for the sign-in, `com.example.app:/signed-out` for sign-out. Use a scheme that is yours alone, such as the application id; it takes letters, digits, `+`, `-` and `.` only, so leave out an underscore.
- **An `https` address** the app is verified for: a universal link on iOS, an App Link on Android. On the Environment's custom auth domain Canopy hosts the address and the files that verify it: `https://auth.example.com/app/<client_id>/callback` for the sign-in, `https://auth.example.com/app/<client_id>/signed-out` for sign-out ("A verified link on a custom auth domain" below). On iOS the browser sheet can return to one only on iOS 17.4 and later; earlier, `signIn()` throws `CanopyUnsupportedRedirectException`.

Which one: when the Environment has an active custom auth domain and the app's iOS minimum deployment target is 17.4 or later, use the `https` address. The phone hands it only to the app the domain names, where any app on the phone can claim a private-use scheme. Otherwise use the private-use scheme, which works on every Environment and every iOS and Android the plugin supports.

## Install

In `pubspec.yaml`, at an exact version:

```yaml
dependencies:
  canopy_flutter: 0.2.2
```

**Android.** In `android/app/build.gradle.kts`, compile against API level 36 or later (it changes neither `minSdk` nor `targetSdk`), build with Kotlin 2.3 or later, and set the `canopyRedirectScheme` manifest placeholder to the scheme of the redirect address. The Android SDK's manifest, merged into the app's, declares the activity that receives every address on that scheme, and the build fails at manifest merging when the placeholder is not set:

```text
android {
    compileSdk = 36

    defaultConfig {
        // The scheme of the redirect address you register: com.example.app
        // for com.example.app:/callback.
        manifestPlaceholders["canopyRedirectScheme"] = "com.example.app"
    }
}
```

**iOS.** The plugin builds through Swift Package Manager only: the iOS SDK is a Swift package, not published to CocoaPods. Swift Package Manager is on unless it was turned off; if it was, turn it on again with `flutter config --enable-swift-package-manager`, and remove any `enable-swift-package-manager: false` under `flutter: config:` in `pubspec.yaml`. Set the app's minimum deployment target to iOS 15.0 or later (**Minimum Deployments** on the Runner target in Xcode). A private-use scheme needs no registration on iOS: the browser sheet receives the answer itself.

## A verified link on a custom auth domain

For an Environment whose custom auth domain is **Active** (**Access Control → Integrations → Custom Auth Domain**), here `auth.example.com`:

1. Name both apps on the one client. Click the client's row, click **Edit client**, and fill in the **Phone app** group: **iOS team ID** (the Apple developer team that signs the app: ten capital letters and digits) and **iOS bundle ID**; **Android package name** (the application id) and, under **Android certificate fingerprints**, the SHA-256 fingerprint of each certificate that signs the app, as `keytool`, `./gradlew signingReport` and the Play Console print them. An app distributed by Google Play names two: its upload key and the app signing key Play re-signs it with. Over the API, `ios_app` with `team_id` and `bundle_id` and `android_app` with `package_name` and `sha256_cert_fingerprints`, on `POST /api/v1/oauth-clients` or `PATCH /api/v1/oauth-clients/:id`. Only a public client may name an app.
2. Register `https://auth.example.com/app/<client_id>/callback` under **Redirect URIs** and `https://auth.example.com/app/<client_id>/signed-out` under **Post-logout redirect URLs**, with the client's own **Client ID** in the path. Click **Save Changes**.
3. **iOS.** Open `ios/Runner.xcworkspace` in Xcode and add the **Associated Domains** capability to the Runner target (**Signing & Capabilities**) with two entries, which become `ios/Runner/Runner.entitlements`:

```text
applinks:auth.example.com
webcredentials:auth.example.com
```

4. **Android.** Keep the `canopyRedirectScheme` placeholder set to the application id, and add the link to the Android SDK's redirect activity in `android/app/src/main/AndroidManifest.xml`:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <application>
        <activity
            android:name="com.canopyio.CanopyRedirectActivity"
            tools:node="merge">
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="https"
                    android:host="auth.example.com"
                    android:pathPrefix="/app/<client_id>/" />
            </intent-filter>
        </activity>
    </application>
</manifest>
```

5. Configure the client with the domain as its issuer and the two addresses:

```dart
import 'package:canopy_flutter/canopy_flutter.dart';

// On a custom auth domain the issuer is the domain itself, and the app
// returns on a verified link under /app/<client_id>/.
final canopy = CanopyClient(
  issuer: 'https://auth.example.com',
  clientId: '<public client_id>',
  redirectUri: 'https://auth.example.com/app/<public client_id>/callback',
  postLogoutRedirectUri:
      'https://auth.example.com/app/<public client_id>/signed-out',
);
```

- Canopy serves `https://auth.example.com/.well-known/apple-app-site-association` and `https://auth.example.com/.well-known/assetlinks.json` from what the Environment's public clients name. A change to a client reaches the files within a minute. Apple fetches its file through its own servers, and Android checks when the app is installed or updated, so phones follow on their own schedule.
- On Android, check the phone's answer with `adb shell pm get-app-links <package name>`: the domain reads `verified`. Until it does, Android does not hand the address to the app and the sign-in does not return: the fingerprint of the certificate that signed this build is the first thing to compare.
- Nothing is served under `/app/<client_id>/`: the phone hands an address there to the app instead of loading it. Every other page of the domain, the hosted sign-in included, still opens in the browser.
- Canopy serves the files on a custom auth domain only. An `https` address on Canopy's own sign-in host (`auth.canopy-io.com`) verifies for no app: an Environment without a custom auth domain uses the private-use scheme.

## The client and the session

Create one `CanopyClient` for the life of the app, and hand it down the tree in a `CanopyScope`:

```dart
import 'package:canopy_flutter/canopy_flutter.dart';
import 'package:flutter/widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // The issuer is the Environment's: the OAuth client's drawer,
  // Credentials → Issuer (or your custom auth domain).
  final canopy = CanopyClient(
    issuer: 'https://auth.canopy-io.com/environments/<environment_id>',
    clientId: '<public client_id>',
    redirectUri: 'com.example.app:/callback',
    postLogoutRedirectUri: 'com.example.app:/signed-out',
    onSessionEnd: (error) {
      // Canopy refused a refresh: the session's lifetime ran out or it was
      // revoked. The snapshot already reads signed out, and the widgets
      // follow it. Clear what the app keeps for this person here.
    },
  );

  runApp(CanopyScope(client: canopy, child: const App()));

  try {
    // Read the session kept from the last run.
    await canopy.restoreSession();
  } on CanopyException {
    // The stored session could not be read (on iOS, before the device's
    // first unlock). The status stays loading; the next call that needs a
    // token reads again.
  }
}

class App extends StatelessWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context) {
    return WidgetsApp(
      color: const Color(0xFF1F4FD8),
      builder: (context, _) => const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  String? _message;

  Future<void> _signIn() async {
    final canopy = CanopyScope.of(context);

    _show(null);

    try {
      await canopy.signIn();
    } on CanopyCancelledException {
      // The person closed the browser: nothing to report.
    } on CanopyUnreachableException {
      _show('Canopy could not be reached. Check the connection and try again.');
    } on CanopyException catch (error) {
      // Canopy refused, or the answer failed its checks. Branch on code,
      // never on the description, which is for logs.
      _show('Sign-in failed (${error.code ?? 'unsupported redirect'}).');
    }
  }

  Future<void> _signOut() async {
    final canopy = CanopyScope.of(context);

    try {
      // Forgets the session even when a later step fails.
      await canopy.signOut();
    } on CanopyException {
      // Only a failure before the session was forgotten (Canopy could not be
      // reached) leaves the person signed in.
      if (await canopy.isSignedIn()) {
        _show('Could not sign out. Check the connection and try again.');
      }
    }
  }

  void _show(String? message) {
    if (mounted) {
      setState(() => _message = message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final canopy = CanopyScope.of(context);
    final message = _message;

    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          // Neither shows while the session loads, so the sign-in button
          // does not flash.
          CanopySignedOut(
            child: GestureDetector(
              onTap: _signIn,
              child: const Text('Sign in'),
            ),
          ),
          CanopySignedIn(
            child: Column(
              children: [
                StreamBuilder<CanopySessionSnapshot>(
                  stream: canopy.changes,
                  initialData: canopy.snapshot,
                  builder: (context, session) =>
                      Text(session.data?.claims?.email ?? 'Signed in'),
                ),
                GestureDetector(
                  onTap: _signOut,
                  child: const Text('Sign out'),
                ),
              ],
            ),
          ),
          if (message != null) Text(message),
        ],
      ),
    );
  }
}
```

- `snapshot` is the latest session the native SDK reported (`CanopySessionSnapshot.loading` until it first does), and `changes` is a broadcast stream of each new one: a sign-in, a refresh, the end of the session, or a permission or organization answer arriving. `getSnapshot()` asks the native side for it now. Nothing polls.
- A snapshot is `{ status, claims, error }`: `status` is `CanopySessionStatus.loading` until `restoreSession()`, the first call that needs a token, or a sign-in has read the store, then `signedIn` or `signedOut`. `claims` is the ID token's (`subject`, `email`, `name`, `organizationId`, `organizationRoles`, `authenticationMethods`, and `claims['<name>']` for the Environment's custom claims). Show them; never authorize from them.
- `signIn()` takes `prompt: CanopyPrompt.login` (always show the form; a browser already signed in to Canopy otherwise comes back with no form), `organization:` (an organization's id), `loginHint:` (an email for the form) and `uiLocales:` (your app's language, `'es'`, so the hosted pages match it).
- On iOS, the system asks the person to allow the app to use the sign-in host before the browser sheet opens, at sign-in and again at sign-out. The app cannot remove it.
- `scopes` defaults to `CanopyClient.defaultScopes` (`openid`, `profile`, `email`). Add `'permissions'` only when the OAuth client's **Scopes** include it: a client created with the defaults refuses any other scope with `invalid_scope`, and nobody can sign in. Every permission check works without it, asked from the API instead of answered by the token.
- Two `CanopyClient`s with the same configuration share one native client and one session. `dispose()` stops a client listening to the native side and leaves the session as it is.

## Calling your API

```dart
import 'dart:convert';
import 'dart:io';

import 'package:canopy_flutter/canopy_flutter.dart';

class SignedOutException implements Exception {}

/// Every call to your API asks for a token, refreshed first when it is
/// within 60 seconds of expiring. Never keep the token in a field or storage,
/// and never log it.
Future<String> loadProjects(CanopyClient canopy) async {
  final token = await canopy.getAccessToken();

  if (token == null) {
    throw SignedOutException();
  }

  final client = HttpClient();

  try {
    final request = await client.getUrl(
      Uri.parse('https://api.example.com/projects'),
    );

    request.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');

    final response = await request.close();

    return await response.transform(utf8.decoder).join();
  } finally {
    client.close();
  }
}
```

- `getAccessToken()` answers `null` when nobody is signed in or the session has ended. The native SDK refreshes one at a time, so the rotated refresh token is never presented twice. A refresh that could not finish (no network, a server fault, a rate limit) throws and keeps the session; the next call tries again.
- Your API verifies the token like any Hosted Login token: `TokenVerifier` with `audience` set to this client's `client_id` ([node.md](node.md)), and authorizes every request.
- `getAccessTokenClaims()` reads the access token's claims (`permissions`, `organizationId`, `organizationPermissions`) for display only: the app cannot check the token's signature.

## Show only what the person may do

```dart
import 'package:canopy_flutter/canopy_flutter.dart';
import 'package:flutter/widgets.dart';

class ProjectActions extends StatelessWidget {
  const ProjectActions({super.key, required this.nodeId});

  final String nodeId;

  @override
  Widget build(BuildContext context) {
    // Edit appears only once the person is known to hold projects.edit at
    // this project's node; the fallback shows while the answer loads, on a
    // denial and on a failure.
    return CanopySignedIn(
      child: CanopyCan(
        permission: 'projects.edit',
        nodeId: nodeId,
        fallback: const Text('Read only'),
        child: GestureDetector(onTap: () {}, child: const Text('Edit')),
      ),
    );
  }
}
```

- `CanopyCan(permission:, nodeId:, child:, fallback:)` asks whether the person holds the permission at that node (walking its ancestors), or anywhere in the Environment without `nodeId`. It asks when it is first built, when its permission or node changes and when the session changes; a rebuild asks nothing. `CanopySignedIn` and `CanopySignedOut` show their `child` while the session has that status and their `fallback` (nothing by default) otherwise, and ask nothing.
- Outside a widget: `checkPermission(permission, nodeId:)`, `checkPermissions([CanopyPermissionCheck(...)])` (answered in order; throws the first failure), and `getPermissionState(permission, nodeId:)`, which reads what is held without asking: `CanopyPermissionLoading`, `CanopyPermissionAllowed`, `CanopyPermissionDenied` (with `reason`) or `CanopyPermissionFailed` (with `error`). Show a gated control only on allowed. `listPermissions()` returns every key the person holds anywhere.
- The checks one frame asks for cross to the native SDK in one message, and the same check asked twice in it crosses once. There, with the `permissions` scope, the access token answers an Environment-wide check (`permissions`) and a check at the session's organization (`org_permissions`) at once; the rest go to `POST /v1/identity/auth/me/permissions/evaluate`, every check asked within 8 milliseconds of the first in one request (up to 100). Each answer is held natively until the token is refreshed, the organization changes or the person signs out; a failed check is held 30 seconds, or as long as `Retry-After` says. The plugin keeps no cache and runs no timer: never add either beside it.
- These checks decide what a screen shows. They never authorize: a permission removed meanwhile can leave a control showing until the next refresh, about 15 minutes, and your API still checks every request ([node.md](node.md), [nestjs.md](nestjs.md)).

A `ListView.builder` builds its rows as they scroll into view, on different frames, so rows that each ask can fall outside one window and send a request each. Ask for every row in one call when the data arrives; each row's `CanopyCan` then finds its answer held, and nothing more goes to Canopy:

```dart
import 'dart:async';

import 'package:canopy_flutter/canopy_flutter.dart';
import 'package:flutter/widgets.dart';

class Project {
  const Project({required this.id, required this.name, required this.nodeId});

  final String id;
  final String name;
  final String nodeId;
}

class ProjectList extends StatefulWidget {
  const ProjectList({super.key, required this.projects});

  final List<Project> projects;

  @override
  State<ProjectList> createState() => _ProjectListState();
}

class _ProjectListState extends State<ProjectList> {
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    unawaited(_askForEveryRow());
  }

  @override
  void didUpdateWidget(ProjectList oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.projects != widget.projects) {
      unawaited(_askForEveryRow());
    }
  }

  Future<void> _askForEveryRow() async {
    final canopy = CanopyScope.of(context);

    try {
      // One request for the whole list.
      await canopy.checkPermissions([
        for (final project in widget.projects)
          CanopyPermissionCheck('projects.edit', nodeId: project.nodeId),
      ]);
    } on CanopyException {
      // Each row's gate shows its fallback on a failure.
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      itemCount: widget.projects.length,
      itemBuilder: (context, index) {
        final project = widget.projects[index];

        return Row(
          children: [
            Expanded(child: Text(project.name)),
            CanopyCan(
              permission: 'projects.edit',
              nodeId: project.nodeId,
              child: GestureDetector(onTap: () {}, child: const Text('Edit')),
            ),
          ],
        );
      },
    );
  }
}
```

## Organizations

For an Environment with organizations on ([access-models.md](access-models.md)):

```dart
import 'package:canopy_flutter/canopy_flutter.dart';
import 'package:flutter/widgets.dart';

class OrganizationSwitcher extends StatefulWidget {
  const OrganizationSwitcher({super.key});

  @override
  State<OrganizationSwitcher> createState() => _OrganizationSwitcherState();
}

class _OrganizationSwitcherState extends State<OrganizationSwitcher> {
  late Future<List<CanopyOrganization>> _organizations;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _organizations = CanopyScope.of(context).listOrganizations();
  }

  Future<void> _switchTo(CanopyClient canopy, String organizationId) async {
    try {
      // A sign-in round trip into that organization; its answer replaces the
      // session, and changes emits.
      await canopy.signIn(organization: organizationId);
    } on CanopyException {
      // Closed or refused: the current session stands.
    }
  }

  @override
  Widget build(BuildContext context) {
    final canopy = CanopyScope.of(context);
    final current = canopy.snapshot.claims?.organizationId;

    return FutureBuilder<List<CanopyOrganization>>(
      future: _organizations,
      builder: (context, result) => Column(
        children: [
          for (final organization in result.data ?? <CanopyOrganization>[])
            GestureDetector(
              onTap: () => _switchTo(canopy, organization.id),
              child: Text(
                organization.id == current
                    ? '${organization.name} (current)'
                    : organization.name,
              ),
            ),
        ],
      ),
    );
  }
}
```

`listOrganizations()` returns the organizations the person belongs to (`id`, `name`, `slug`, `roles`, `administers`, `portalAccess`), read once and held natively like a permission answer; `getOrganizationsState()` reads it without asking. There is no other way to switch: signing in again with `organization:` is the switch.

## What the plugin does, so the app does not

- Keeps the session in the native SDK: in the Keychain on iOS, and on Android in a file in the app's private, no-backup storage, encrypted under a key held in the Android Keystore. Never copy the access token into `shared_preferences`, `flutter_secure_storage`, a database or a file of your own: ask `getAccessToken()` each time.
- Checks the answer's `state` and the ID token's issuer, audience, nonce and expiry before keeping anything.
- Refreshes the access token when it is within 60 seconds of expiring, and ends the session on its own only when Canopy refuses a refresh, calling `onSessionEnd`; a refresh that could not finish ends nothing.
- Signs out of both halves: `signOut()` forgets the session, revokes its refresh token, then opens Canopy's end-session page in the browser, so the next sign-in asks for the person again. Clearing the app's own state instead leaves the person's Canopy session in the browser, and the next sign-in comes straight back with no form.

## How long a session lasts

A public client's session ends a fixed time after sign-in, however often it refreshes: 30 days by default, set per Environment as **Public app session lifetime** on the **Tokens** tab of **Tokens & Keys**. Then the next refresh answers `invalid_grant`, `getAccessToken()` answers `null`, `onSessionEnd` fires and the snapshot reads `signedOut` with that error: show the sign-in screen.

## Errors

Every failure is a `CanopyException`:

- `CanopyCancelledException`: the person closed the browser. Not an error to show: leave the sign-in button where it was. Closing it at sign-out ends nothing more; the session was already forgotten.
- `CanopyRefusedException`: Canopy answered and refused, or the client refused what it was handed. Branch on `code`: an OAuth error (`invalid_grant`, `invalid_scope`, `login_required`), the API's code (`request.rate_limited`, with `retryAfterSeconds`), or the client's own (`state_mismatch`: the answer was for a sign-in this client did not start; `invalid_token`: the ID token failed its checks; `invalid_issuer`: the discovery document cannot be used, so check the issuer; `server_error`, which also covers a failure on the device that is not Canopy's; `session_changed`: the person signed out while a sign-in or refresh was finishing, and nothing was kept). `needsSignIn` is true for `login_required`, `interaction_required` and `consent_required`, the answers to a `CanopyPrompt.none` sign-in that needs the person: show the sign-in button, never retry silently.
- `CanopyUnreachableException`: no answer could be read from `url` (no network, or an answer that did not decode). Nothing changed; offer to try again.
- `CanopyUnsupportedRedirectException`: the redirect or post-logout address cannot receive an answer on this platform: an `https` address on iOS before 17.4, or an `http` one. Use a private-use scheme, or a verified link with the app's iOS minimum deployment target at 17.4.
