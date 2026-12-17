# Android app: `com.canopy-io:canopy-android`

An Android app signs in through Hosted Login as a **public** OAuth client: it has a client ID and no secret, opens Canopy's hosted sign-in in a Custom Tab, and PKCE binds the answer to the app that asked. The Kotlin library `com.canopy-io:canopy-android`, from Maven Central, runs all of it: the Custom Tab, PKCE, the code exchange and the ID token's checks, the session encrypted under an Android Keystore key, refresh, sign-out and permission checks. Never put the sign-in in a `WebView`, and never build the OAuth flow beside it.

The library also signs a person in inside the app, with no browser: `com.canopyio.CanopyDirectClient` on Canopy's Direct API with a publishable key marked native, and the second library `com.canopy-io:canopy-android-ui`, whose embedded sign-in form (`CanopySignIn`) and account form (`CanopyAccount`) are drawn in Jetpack Compose over it ("Sign-in inside the app: the embedded forms" below). [choosing.md](choosing.md), "Phone apps", says when to take which. Never draw the sign-in screens or call `/v1/identity/auth/*` by hand when the form does it.

Android 7.0 (API level 24) or later. Its calls are suspend functions: call them from a coroutine. Installing it adds `kotlinx-coroutines`, AndroidX Browser, for the Custom Tab, and AndroidX Credential Manager with its Google Play services artifact, for the Direct API client's passkey prompts.

## Set up, once per Environment

1. In the Developer Console, open **Access Control → Integrations → OAuth Clients** and click **Register OAuth Client**. Set **Client Type** to **Public** (it cannot change later) and give it a **Name**, such as `Android app`. Under **Redirect URIs**, type the app's redirect address and click **Add URI**. Under **Post-logout redirect URLs**, type the app's sign-out address and click **Add URL**: without one, sign-out still ends the person's Canopy session, but leaves them on Canopy's signed-out page to close the Custom Tab themselves. Under **Scopes**, tick each scope the app will ask for beyond `profile` and `email`, which start ticked (`openid` is always included): `permissions` when the app passes it in `scopes`. A scope the client does not hold is refused with `invalid_scope` before the sign-in page opens. Click **Register** and copy the **Client ID**; a public client has no secret.
2. Click the client's row: the **OAuth Client Details** drawer's **Credentials** show the **Issuer** the app is configured with, and **Edit client** changes the addresses and the scopes later. Over the API, `POST /api/v1/oauth-clients` with `"client_type": "public"`, `redirect_uris`, `post_logout_redirect_uris` and `scopes` registers the same client in one call.

The addresses are matched exactly, with no wildcards:

- **A private-use scheme** in reverse-domain form, a colon and a single slash: `com.example.app:/callback` for the sign-in, `com.example.app:/signed-out` for sign-out. Use your own reverse-domain name, such as the application id. A scheme is not reserved for one app: another app on the phone can declare the same scheme and receive the answer. PKCE binds each sign-in to the app that started it, so that other app cannot sign in with the answer, though it can keep it from reaching your app. The scheme takes letters, digits, `+`, `-` and `.` only: leave out an underscore.
- **An `https` App Link** your app is verified for. On the Environment's custom auth domain Canopy hosts the address and the file that verifies it: `https://auth.example.com/app/<client_id>/callback` for the sign-in, `https://auth.example.com/app/<client_id>/signed-out` for sign-out ("A verified link on a custom auth domain" below).

Which one: when the Environment has an active custom auth domain, use the App Link. Android hands it only to the app the domain names, signed with a certificate the domain lists, where any app on the phone can claim a private-use scheme, so it is the stronger address. Otherwise use the private-use scheme, which works on every Environment.

## Install

In the app module's `build.gradle.kts`: compile against API level 36 or later (it changes neither `minSdk` nor `targetSdk`), build with Kotlin 2.3 or later, name the scheme of the redirect address in the `canopyRedirectScheme` manifest placeholder, and add the library at an exact version:

```text
android {
    compileSdk = 36

    defaultConfig {
        // The scheme of the redirect address you register: com.example.app
        // for com.example.app:/callback.
        manifestPlaceholders["canopyRedirectScheme"] = "com.example.app"
    }
}

dependencies {
    implementation("com.canopy-io:canopy-android:0.4.0")
    // Only for the embedded sign-in and account forms, at the same version:
    implementation("com.canopy-io:canopy-android-ui:0.4.0")
}
```

`canopy-android-ui` adds Compose UI, Compose Foundation and AndroidX Lifecycle's ViewModel, and depends on no Material. An app that signs in through Hosted Login, or draws its own form on `CanopyDirectClient`, leaves it out: installing only `canopy-android` brings in no Compose.

The library's manifest, merged into the app's, declares the `INTERNET` permission and `com.canopyio.CanopyRedirectActivity`, which receives every address on that scheme. The build fails at manifest merging when the placeholder is not set.

## A verified link on a custom auth domain

For an Environment whose custom auth domain is **Active** (**Access Control → Integrations → Custom Auth Domain**), here `auth.example.com`:

1. Name the app on its client. Click the client's row, click **Edit client**, and fill in the **Phone app** group: **Android package name** (the application id) and, under **Android certificate fingerprints**, the SHA-256 fingerprint of each certificate that signs the app, as `keytool`, `./gradlew signingReport` and the Play Console print them. An app distributed by Google Play names two: its upload key and the app signing key Play re-signs it with. Add the debug certificate's too while debug builds sign in against this Environment. Over the API, `android_app` with `package_name` and `sha256_cert_fingerprints`, on `POST /api/v1/oauth-clients` or `PATCH /api/v1/oauth-clients/:id`. Only a public client may name an app.
2. Register `https://auth.example.com/app/<client_id>/callback` under **Redirect URIs** and `https://auth.example.com/app/<client_id>/signed-out` under **Post-logout redirect URLs**, with the client's own **Client ID** in the path. Click **Save Changes**.
3. Keep the `canopyRedirectScheme` placeholder set to the application id, and add the link to the library's redirect activity in `AndroidManifest.xml`:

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

4. Configure the client with the domain as its issuer and the two addresses:

```kotlin
import android.content.Context
import com.canopyio.CanopyClient

// On a custom auth domain the issuer is the domain itself, and the app
// returns on a verified link under /app/<client_id>/.
fun verifiedLinkClient(context: Context): CanopyClient =
    CanopyClient(
        context = context,
        issuer = "https://auth.example.com",
        clientId = "<public client_id>",
        redirectUri = "https://auth.example.com/app/<public client_id>/callback",
        postLogoutRedirectUri = "https://auth.example.com/app/<public client_id>/signed-out",
    )
```

- Canopy serves `https://auth.example.com/.well-known/assetlinks.json` from what the Environment's public clients name: each package with its fingerprints, for opening the domain's links and for using the sign-in credentials saved for it. A change to a client reaches the file within a minute; Android checks it when the app is installed or updated.
- Check the phone's answer with `adb shell pm get-app-links <package name>`: the domain reads `verified`. Until it does, Android does not hand the address to the app and the sign-in does not return: the fingerprint of the certificate that signed this build is the first thing to compare.
- Nothing is served under `/app/<client_id>/`: Android hands an address there to the app instead of loading it. Every other page of the domain, the hosted sign-in included, still opens in the Custom Tab.
- Canopy serves the file on a custom auth domain only. An `https` address on Canopy's own sign-in host (`auth.canopy-io.com`) verifies for no app: an Environment without a custom auth domain uses the private-use scheme.
- An App Link on another domain of yours, such as `https://app.example.com/callback`, works the same way when that domain hosts its own `assetlinks.json` ([Digital Asset Links](https://developer.android.com/training/app-links/verify-android-applinks)) and the intent filter names that host and path.

## The client and the session

Create one `CanopyClient` for the app and keep it for the app's life, in the `Application`. Every method is safe from any coroutine on any thread, the main thread included: the work runs off it.

```kotlin
import android.app.Application
import com.canopyio.CanopyClient

class App : Application() {
    lateinit var canopy: CanopyClient
        private set

    override fun onCreate() {
        super.onCreate()

        // The issuer is the Environment's: the OAuth client's drawer,
        // Credentials → Issuer (or your custom auth domain).
        canopy =
            CanopyClient(
                context = this,
                issuer = "https://auth.canopy-io.com/environments/<environment_id>",
                clientId = "<public client_id>",
                redirectUri = "com.example.app:/callback",
                postLogoutRedirectUri = "com.example.app:/signed-out",
                onSessionEnd = { _ ->
                    // Canopy refused a refresh: the session's lifetime ran out
                    // or it was revoked. Called once, on a background thread;
                    // the snapshot already reads SIGNED_OUT, so the screen
                    // follows changes(). Clear what the app keeps for this
                    // person here.
                    clearPersonalData()
                },
            )
    }

    private fun clearPersonalData() {}
}
```

The view model reads the session at launch and again each time `changes()` emits: a sign-in, a refresh, the end of the session, or a permission or organization answer arriving. Nothing polls.

```kotlin
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.canopyio.CanopyClient
import com.canopyio.CanopyError
import com.canopyio.SessionSnapshot
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class SessionViewModel(private val canopy: CanopyClient) : ViewModel() {
    private val _snapshot = MutableStateFlow<SessionSnapshot?>(null)
    val snapshot: StateFlow<SessionSnapshot?> = _snapshot.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    init {
        viewModelScope.launch {
            // Collect before reading: a change made before a collector starts
            // is not replayed to it.
            launch(start = CoroutineStart.UNDISPATCHED) {
                canopy.changes().collect { _snapshot.value = canopy.getSnapshot() }
            }

            try {
                canopy.restoreSession()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                // The stored session could not be read. The status stays
                // LOADING; the next call that needs a token reads again.
            }

            _snapshot.value = canopy.getSnapshot()
        }
    }

    fun signIn() {
        viewModelScope.launch {
            _message.value = null

            try {
                canopy.signIn()
            } catch (_: CanopyError.Cancelled) {
                // The person closed the Custom Tab: nothing to report.
            } catch (_: CanopyError.Unreachable) {
                _message.value = "Canopy could not be reached. Check the connection and try again."
            } catch (error: CanopyError) {
                // Canopy refused, or the answer failed its checks. Branch on
                // code, never on the message, which is for logs.
                _message.value = "Sign-in failed (${error.code ?: "unsupported redirect"})."
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            try {
                // Forgets the session first: the person is signed out of the
                // app whatever fails after.
                canopy.signOut()
            } catch (_: CanopyError.Unreachable) {
                // Canopy could not be told, so the session may still stand
                // there.
                _message.value = "Signed out of this app, but Canopy could not be reached."
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                // Any other failure also comes after the session was
                // forgotten, such as the store failing to delete it: the
                // person is signed out, and the next launch starts signed out.
            }
        }
    }
}

@Composable
fun RootScreen(model: SessionViewModel) {
    val snapshot by model.snapshot.collectAsState()
    val message by model.message.collectAsState()

    when (snapshot?.status) {
        SessionSnapshot.Status.SIGNED_IN ->
            Column {
                Text(snapshot?.claims?.email ?: "Signed in")
                Button(onClick = model::signOut) { Text("Sign out") }
                message?.let { Text(it) }
            }
        SessionSnapshot.Status.SIGNED_OUT ->
            Column {
                Button(onClick = model::signIn) { Text("Sign in") }
                message?.let { Text(it) }
            }
        // Loading: neither button, so the sign-in button does not flash.
        else -> CircularProgressIndicator()
    }
}
```

- `getSnapshot()` is `SessionSnapshot(status, claims, error)`: `status` is `LOADING` until `restoreSession()`, the first call that needs a token, or a sign-in has read the store, then `SIGNED_IN` or `SIGNED_OUT`. `claims` is the ID token's (`subject`, `email`, `name`, `organizationId`, `organizationRoles`, `authenticationMethods`, and `claims["<name>"]` for the Environment's custom claims). Show them; never authorize from them.
- Catching `Exception` around a suspend call also catches the coroutine's own `CancellationException`: rethrow it, as above. `CanopyError.Cancelled` is the person closing the Custom Tab, not a coroutine cancellation.
- `signIn(SignInOptions(...))` takes `prompt = SignInOptions.Prompt.LOGIN` (always show the form; a browser already signed in to Canopy otherwise comes back with no form), `organization` (an organization's id), `loginHint` (an email for the form) and `uiLocales` (your app's language, `"es"`, so the hosted pages match it).
- `scopes` defaults to `CanopyClient.DEFAULT_SCOPES` (`openid`, `profile`, `email`). Add `"permissions"` only when the OAuth client's **Scopes** include it: a client created with the defaults refuses any other scope with `invalid_scope`, and nobody can sign in. Every permission check works without it, asked from the API instead of answered by the token.

## Calling your API

```kotlin
import com.canopyio.CanopyClient
import java.net.HttpURLConnection
import java.net.URI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SignedOutException : Exception("Nobody is signed in")

// Every call to your API asks for a token, refreshed first when it is within
// 60 seconds of expiring. Never keep the token in a field or storage.
suspend fun loadProjects(canopy: CanopyClient): String {
    val token = canopy.getAccessToken() ?: throw SignedOutException()

    return withContext(Dispatchers.IO) {
        val connection =
            URI("https://api.example.com/projects").toURL().openConnection() as HttpURLConnection

        connection.setRequestProperty("Authorization", "Bearer $token")

        try {
            connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
            connection.disconnect()
        }
    }
}
```

- `getAccessToken()` answers `null` when nobody is signed in or the session has ended. Calls made at the same time share one refresh, so the rotated refresh token is never presented twice. A refresh that could not finish (no network, a server fault, a rate limit) throws and keeps the session; the next call tries again.
- Your API verifies the token like any Hosted Login token: `TokenVerifier` with `audience` set to this client's `client_id` ([node.md](node.md)), and authorizes every request.
- `getAccessTokenClaims()` reads the access token's claims (`permissions`, `organizationId`, `organizationPermissions`) for display only: the app cannot check the token's signature.

## Show only what the person may do

```kotlin
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import com.canopyio.CanopyClient
import com.canopyio.CanopyError
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch

// Edit appears only for someone who holds projects.edit at this project's
// node, and follows the session: a refresh, a new organization, a sign-out.
@Composable
fun EditButton(canopy: CanopyClient, nodeId: String) {
    val allowed by
        produceState(initialValue = false, canopy, nodeId) {
            // A failed check is false too: nothing appears that the person
            // cannot use. A held answer comes back with no request.
            suspend fun holds(): Boolean =
                try {
                    canopy.checkPermission("projects.edit", nodeId = nodeId)
                } catch (_: CanopyError) {
                    false
                }

            launch(start = CoroutineStart.UNDISPATCHED) {
                canopy.changes().collect { value = holds() }
            }

            value = holds()
        }

    if (allowed) {
        Button(onClick = {}) { Text("Edit") }
    }
}
```

- `checkPermission(permission, nodeId)` asks whether the person holds the permission at that node (walking its ancestors), or anywhere in the Environment without `nodeId`. With the `permissions` scope the access token answers an Environment-wide check (`permissions`) and a check at the session's organization (`org_permissions`) at once, with no request; the rest go to `POST /v1/identity/auth/me/permissions/evaluate`.
- Every check asked within 8 milliseconds of the first, from any coroutine, goes in one request (up to 100 checks), so the composables of one screen share it. Each answer is held until the token is refreshed, the organization changes or the person signs out; a failed check is held 30 seconds, or as long as `Retry-After` says, before it is asked again. Never add a cache, a timer or a re-check of your own beside it: each multiplies the requests every person's phone makes.
- `getPermissionState(permission, nodeId)` reads what is held without asking: `PermissionState.Loading`, `Allowed`, `Denied(reason)` or `Error(error)`. Show a gated control only on `Allowed`. It is a suspend function like the rest, so a row reads it from `produceState`. `listPermissions()` returns every key the person holds anywhere.
- These checks decide what a screen shows. They never authorize: a permission removed meanwhile can leave a control showing until the next refresh, about 15 minutes, and your API still checks every request ([node.md](node.md), [nestjs.md](nestjs.md)).

A `LazyColumn` composes its rows as they scroll into view, on different frames, so rows that each ask can fall outside one window and send a request each. Ask for every row in one call when the data arrives:

```kotlin
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import com.canopyio.CanopyClient
import com.canopyio.CanopyError
import com.canopyio.PermissionCheck

data class Project(val id: String, val name: String, val nodeId: String)

@Composable
fun ProjectList(canopy: CanopyClient, projects: List<Project>) {
    val editable by
        produceState(initialValue = emptySet<String>(), canopy, projects) {
            // One request for the whole list, answered in the checks' order.
            val checks = projects.map { PermissionCheck("projects.edit", it.nodeId) }
            val answers =
                try {
                    canopy.checkPermissions(checks)
                } catch (_: CanopyError) {
                    emptyList()
                }

            value = projects.zip(answers).filter { it.second }.map { it.first.id }.toSet()
        }

    LazyColumn {
        items(projects, key = { it.id }) { project ->
            Row {
                Text(project.name)

                if (project.id in editable) {
                    Button(onClick = {}) { Text("Edit") }
                }
            }
        }
    }
}
```

A row composed later can read its answer with `getPermissionState`, which asks nothing.

## Organizations

For an Environment with organizations on ([access-models.md](access-models.md)):

```kotlin
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import com.canopyio.CanopyClient
import com.canopyio.CanopyError
import com.canopyio.Organization
import com.canopyio.SignInOptions
import kotlinx.coroutines.launch

@Composable
fun OrganizationSwitcher(canopy: CanopyClient) {
    val scope = rememberCoroutineScope()
    val current by produceState<String?>(initialValue = null, canopy) {
        value = canopy.getClaims()?.organizationId
    }
    val organizations by
        produceState(initialValue = emptyList<Organization>(), canopy) {
            value =
                try {
                    canopy.listOrganizations()
                } catch (_: CanopyError) {
                    emptyList()
                }
        }

    Column {
        organizations.forEach { organization ->
            TextButton(
                onClick = {
                    // A sign-in round trip into that organization; its answer
                    // replaces the session, and changes() emits.
                    scope.launch {
                        try {
                            canopy.signIn(SignInOptions(organization = organization.id))
                        } catch (_: CanopyError) {}
                    }
                }
            ) {
                Text(
                    if (organization.id == current) "${organization.name} (current)"
                    else organization.name
                )
            }
        }
    }
}
```

`listOrganizations()` returns the organizations the person belongs to (`id`, `name`, `slug`, `roles`, `administers`, `portalAccess`), read once and held like a permission answer; `getOrganizationsState()` reads it without asking. There is no other way to switch: signing in again with `SignInOptions(organization = id)` is the switch.

## What the library does, so the app does not

- Keeps the session in a file in the app's private, no-backup storage, encrypted with AES-GCM under a key held in the Android Keystore, so it is never copied to another device. Never copy a token out of it into `SharedPreferences`, DataStore, a database or a file of your own. `tokenStore` replaces the store; `InMemoryTokenStore()` keeps nothing between launches.
- Checks the answer's `state` and the ID token's issuer, audience, nonce and expiry before keeping anything.
- Refreshes the access token when it is within 60 seconds of expiring, one refresh at a time.
- Ends the session on its own only when Canopy refuses a refresh, and calls `onSessionEnd` once; a refresh that could not finish ends nothing.
- Signs out of both halves: `signOut()` forgets the session, revokes its refresh token, then opens Canopy's end-session page in a Custom Tab with the ID token as the hint, so the next sign-in asks for the person again. A sign-in or refresh that finishes after a sign-out never undoes it. The session is forgotten first, so the person is signed out of the app even with no network. `signOut()` throws `CanopyError.Unreachable` when Canopy's discovery document could not be read, or when the revocation got no answer and the Custom Tab was closed before it came back on `postLogoutRedirectUri`: the session may then still stand at Canopy. Without a `postLogoutRedirectUri`, closing the tab is how it ends, so the app cannot be told whether Canopy was reached. When the store cannot delete the session, `KeystoreTokenStore` empties its file, so the next launch starts signed out, and `signOut()` throws the store's `IOException` once every other step is done. A thrown `signOut()` never leaves the person signed in to the app: never show it as "still signed in" or offer to sign out again. Clearing the app's own state instead leaves the person's Canopy session in the browser, and the next sign-in comes straight back with no form.
- Batches permission checks and holds their answers, and the organizations list, until the token changes.

## How long a session lasts

A public client's session ends a fixed time after sign-in, however often it refreshes: 30 days by default, set per Environment as **Public app session lifetime** on the **Tokens** tab of **Tokens & Keys**. Then the next refresh answers `invalid_grant`, `getAccessToken()` answers `null`, `onSessionEnd` fires and the snapshot reads `SIGNED_OUT` with that error: show the sign-in screen.

## Errors

Every failure is a `CanopyError`, except a stored session that cannot be read, or that `signOut()` could not delete, which throws the store's own error:

- `CanopyError.Cancelled`: the person closed the Custom Tab. Not an error to show: leave the sign-in button where it was. Closing it at sign-out is not this error: the session was already forgotten, and `signOut()` returns, or throws the unreachable error described above.
- `CanopyError.Refused`: Canopy answered and refused, or the client refused what it was handed. Branch on `code`: an OAuth error (`invalid_grant`, `invalid_scope`, `login_required`), the API's code (`request.rate_limited`, with `retryAfterSeconds`), or the client's own (`state_mismatch`: the answer was for a sign-in this client did not start; `invalid_token`: the ID token failed its checks; `invalid_issuer`: the discovery document cannot be used, so check the issuer; `server_error`; `session_changed`: the person signed out while a sign-in or refresh was finishing, and nothing was kept). `needsSignIn` is true for `login_required`, `interaction_required` and `consent_required`, the answers to a `Prompt.NONE` sign-in that needs the person: show the sign-in button, never retry silently.
- `CanopyError.Unreachable`: no answer could be read from `url` (no network, an answer that did not decode, or a redirect). No request follows a redirect: `reason` names the origin it pointed to, and the `issuer` or `baseUrl` must be set to that final address. A refresh that meets one keeps the session. Outside `signOut()` nothing changed: offer to try again. From `signOut()`, the person is already signed out of the app.
- `CanopyError.UnsupportedRedirectUri`: the redirect or post-logout address cannot receive an answer on Android (an `http` address, for example). Use a private-use scheme or a verified App Link.
- `restoreSession()` throws the store's own error, not a `CanopyError`, when the stored session cannot be read; the session stays unread and `LOADING`, and the next call that needs it reads again (and throws that error if it still cannot).

## Sign-in inside the app: the embedded forms

`com.canopy-io:canopy-android-ui` draws Canopy's sign-in and account screens in Jetpack Compose, in the Environment's look, wording and languages, over a `CanopyDirectClient`: signing in by password, emailed code, passkey, single sign-on or a social provider, signing up with the Environment's sign-up fields, verifying the address and resetting the password (by code or by link), a second factor and setting one up, recovery codes, **Finish your profile**, and invitations. Where the Environment requires a CAPTCHA, the form solves it on the device. It reads the Environment's configuration, wording and look at run time, so a change saved in the Developer Console reaches the app with no release. It follows the device's dark theme, font size and TalkBack.

### Set up, once per Environment

1. A publishable key marked native: **Access Control → Integrations → Publishable Keys**, **Create Key**, **Used by** set to **Native**. A native key's session returns the refresh token in the response body, which the client keeps encrypted under an Android Keystore key. The key is not a secret.
2. For single sign-on and social sign-in (and linking a social account in the account form): a return address on the `canopyRedirectScheme` scheme, such as `com.example.app:/sso`, under **Redirect URLs** (**Tenant → Authentication**, the **Allowed URLs** tab), passed to the form as `returnUrl`. `com.canopyio.CanopyRedirectActivity` receives it. Another app can declare the same scheme and receive the return, but each start carries a PKCE challenge that only this client's verifier answers, so that app cannot sign in with it, though it can keep it from reaching your app. An `https` App Link verified for the app and added to the activity's intent filter cannot be claimed by another app, so it is the stronger return address. Without a return address those buttons are absent. They open a Custom Tab; closing it returns to the same screen.
3. For passkeys: "Passkeys in the form" below.
4. The app's API verifies the form's access tokens with the Environment's id as `audience`: a Direct API token's `aud` is the Environment's id, never a client id. An API that also takes the app's Hosted Login tokens lists both, `[clientId, environmentId]` ([node.md](node.md)).

### The client and the sign-in form

```kotlin
import android.app.Application
import com.canopyio.CanopyDirectClient

class App : Application() {
    lateinit var direct: CanopyDirectClient
        private set

    override fun onCreate() {
        super.onCreate()

        // One client for the app's life, with the native publishable key and
        // the Direct API's address: Canopy's, or your custom auth domain.
        direct =
            CanopyDirectClient(
                context = this,
                publishableKey = "<native publishable key>",
                baseUrl = "https://auth.canopy-io.com",
                onSessionEnd = { _ ->
                    // Canopy refused a refresh or the session was revoked.
                    // The snapshot already reads SIGNED_OUT.
                },
            )
    }
}
```

```kotlin
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.canopyio.CanopyDirectClient
import com.canopyio.SessionSnapshot
import com.canopyio.ui.CanopyColorPair
import com.canopyio.ui.CanopyFormAppearance
import com.canopyio.ui.CanopySignIn
import com.canopyio.ui.CanopySignInOptions
import com.canopyio.ui.CanopySignInOutcome
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class DirectSessionViewModel(private val direct: CanopyDirectClient) : ViewModel() {
    private val _snapshot = MutableStateFlow<SessionSnapshot?>(null)
    val snapshot: StateFlow<SessionSnapshot?> = _snapshot.asStateFlow()

    init {
        viewModelScope.launch {
            launch(start = CoroutineStart.UNDISPATCHED) {
                direct.changes().collect { _snapshot.value = direct.getSnapshot() }
            }

            try {
                // At launch: trade the refresh token kept from the last run.
                direct.start()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                // The restore could not finish. Nothing is settled; the next
                // call that needs a token tries again.
            }

            _snapshot.value = direct.getSnapshot()
        }
    }
}

@Composable
fun SignedInPerson(model: DirectSessionViewModel) {
    val snapshot by model.snapshot.collectAsState()

    // A Direct API session names the person in identity. Its claims is null.
    Text(snapshot?.identity?.email ?: "Signed in")
}

@Composable
fun SignInScreen(client: CanopyDirectClient, showHome: () -> Unit, close: () -> Unit) {
    CanopySignIn(
        client,
        options = CanopySignInOptions(returnUrl = "com.example.app:/sso", showsCancel = true),
        // The library uses no Material: pass the app's theme colors itself.
        appearance =
            CanopyFormAppearance(
                accent = CanopyColorPair(MaterialTheme.colorScheme.primary),
                controlRadius = 12f,
            ),
    ) { outcome ->
        when (outcome) {
            // The session is the client's: nothing to store.
            is CanopySignInOutcome.SignedIn -> showHome()
            CanopySignInOutcome.Cancelled -> close()
            // The form could not load, and shows a way to try again.
            is CanopySignInOutcome.Failed -> Unit
        }
    }
}
```

- Show the person from `snapshot.identity` (`identity?.email`). A Direct API session's `claims` is `null`, so an app moving from `CanopyClient` replaces every `claims` read with `identity`.
- `CanopyDirectClient(context, publishableKey, baseUrl, tokenStore, onSessionEnd)`: `baseUrl` is `https://auth.canopy-io.com` or the Environment's custom auth domain. `start()` answers `DirectSignInResult.Step` (signed in) or `DirectSignInResult.SignedOut`; given the address a single sign-on, social sign-in or account link returned to, `start(url)` finishes it.
- `CanopySignIn(client, modifier, start, options, appearance, onOutcome)`. `start` is `CanopySignInStart.SignIn` (the default), `CanopySignInStart.SignUp`, or `CanopySignInStart.Link(url)` for an emailed link ("Emailed links" below); changing it starts the form over there.
- `CanopySignInOptions` sets `language` (else the device's first language the Environment offers, else its default), `organization` (an organization's id to sign straight into), `returnUrl`, `showsCancel` (a **Cancel** for a form the app presents) and `onScreenChange` (each `CanopySignInScreen`, such as `LOGIN`, `MFA_CHALLENGE` or `FINISH_PROFILE`).
- `onOutcome` is called on the main thread with `CanopySignInOutcome.SignedIn` (its `identity` and `mfaEnrollmentPending`) once a session is open, `Cancelled` when the person presses **Cancel**, or `Failed` (its `error`) when the form could not load the Environment's configuration, wording or look. Every other refusal is shown inside the form: show none of your own.
- The form fills the space it is given, draws its own background, scrolls above the keyboard and never closes itself: the app moves on from `onOutcome`. Draw it inside an activity or fragment, whose view model store holds it. It keeps its place through a rotation and comes back after the process is ended, never with a password, code or token. On a screen with its own back link, the system back does what that link does; elsewhere back is the app's. In an app built with views, `CanopySignInView(context)` is the same form, with `client`, `start`, `options`, `appearance` and `onOutcome` as properties.
- Secrets on the screen: while recovery codes or an authenticator app's key show, on Android 13 and later the form turns off the activity's picture in the Recents screen, and turns it back on when they leave, even if the app had turned it off itself. An app that keeps that activity out of Recents, or hides the codes before Android 13, sets `FLAG_SECURE` on the window (which also blocks screenshots), never `setRecentsScreenshotEnabled(false)`; the form never changes `FLAG_SECURE`. `onScreenChange` names the screens that show them (`CanopySignInScreen`, `CanopyAccountScreen`).
- Insets: its content keeps clear of the system bars, the cutout and the keyboard through the window insets no ancestor has consumed. A parent that pads it by hand with `PaddingValues` (a `Scaffold`'s inner padding) also calls `consumeWindowInsets` with them.
- The branding's support, terms and privacy links and the attribution mark are drawn under the form; its notice and footer content are not. Put what they say on your own screen around the form.

### The session

The form's session is the client's, on the same session layer as `CanopyClient`: the refresh token in the app's private, no-backup storage, encrypted under an Android Keystore key, the access token in memory, refreshed within 60 seconds of expiring, one refresh at a time. `getAccessToken()`, `refresh()`, `getSnapshot()`, `changes()`, `getAccessTokenClaims()`, the permission checks (`checkPermission`, `checkPermissions`, `getPermissionState`, `listPermissions`) and `listOrganizations()` answer as they do on `CanopyClient` (the sections above). The differences:

- The snapshot names the person in `identity` (`DirectIdentity`: `id`, `email`, `firstName`, `lastName`), and `getIdentity()` reads it; `claims` is for a Hosted Login session.
- `switchOrganization(organizationId)` moves the session into another organization, with no browser.
- `signOut()` forgets the session, then asks Canopy to end it, with no browser page. Whatever Canopy answers, the person is signed out here. Only no answer at all throws (`CanopyError.Unreachable`), since the session may still stand at Canopy; when the store cannot be read or cannot delete the session, the person is signed out all the same and `signOut()` throws the store's error once Canopy has answered.
- A `CanopyClient` does not read this session, nor this client the Hosted Login one: each keeps its own. Read the session from the client that signed the person in.
- Beyond the Hosted Login codes, `CanopyError.Refused` can carry `passkey_cancelled` (the person closed the system's prompt, or no key answers: show nothing) or `passkey_failed` (the device cannot run it); neither has a `status`.

### Emailed links

Verification, password-reset and invitation emails open Canopy's hosted pages unless the Environment's **Auth email links land on** (**Tenant → Authentication**, the **Allowed URLs** tab; `authLinksBaseUrl` in `getConfig()`) is your own domain. Then they link to `/verify-email`, `/reset-password` and `/accept-invite` there with `?token=`. Declare an App Link for those paths on the activity that shows the form, and pass the address it was opened with as `CanopySignInStart.Link(intent.data.toString())`. Handle all three before changing the setting. A forgotten password started in the form is reset with an emailed code, with no link.

### Appearance

The form wears the Environment's branding, read as values (`getTheme()`: colors for both looks, fonts by family, corner radius, card, logo). The hosted pages' **Custom CSS**, **Page Template**, header, notice and footer content and background images never reach it. `CanopyFormAppearance` lays the app's values over the Environment's look: `colorScheme` (`CanopyColorScheme.LIGHT` or `DARK`), `accent`, `buttonText`, `background`, `surface` and `text` (each a `CanopyColorPair`, one color or a light and a dark one), `controlRadius` and `cardRadius` in dp, `headingFontFamily` and `bodyFontFamily` (`FontFamily`), and a `logo` painter. A value left `null` keeps the Environment's. To match the app's Material 3 theme, pass colors from `MaterialTheme.colorScheme`; an app that picks light or dark itself passes the same choice as `colorScheme`.

### Passkeys in the form

Passkeys need Android 9 (API level 28) or later. With a native key, every passkey call runs under the domain the phone trusts the app with, and Canopy accepts an answer only from the Environment's own apps:

1. A relying party a phone can use: the Environment's **Relying-party id**, once its domain serves `/.well-known/assetlinks.json` granting the app `delegate_permission/common.get_login_creds` and **Use this domain for passkeys in phone apps** is turned on beside it (**Phone app files** under **Passkey relying party** shows what to serve); otherwise the Environment's active custom auth domain, which serves the file itself. With neither, the app has no passkeys.
2. The app named on an active public OAuth client: **Phone app**, **Android package name** and the **Android certificate fingerprints** of every certificate that signs a build people install (`android_app` over the API). The same app signed with another certificate is refused.

`getConfig().nativePasskeysAvailable` is `true` once both hold. The form shows a passkey sign-in, a passkey or security key for a second factor, and adding a sign-in passkey only while it is `true` and the device runs Android 9 or later; otherwise those controls are absent. A form of your own checks the same: while it is `false`, every passkey call is refused with `403 auth.native_passkeys_unavailable`. A passkey made for another domain, such as one made on the hosted pages on Canopy's own address, is not offered in the app.

### The account form

`CanopyAccount` is the person's own security settings and profile for someone signed in on a `CanopyDirectClient`: the address (changed with a code sent to the new one), the password, sign-in passkeys, linked social accounts, second factors and recovery codes, sessions and trusted devices, and **Profile** with the sign-up fields they may see. It asks **Verify it's you** before each change that needs it, and saves the profile with its version. A person signed in through Hosted Login is sent to Canopy's hosted security page instead.

```kotlin
import androidx.compose.runtime.Composable
import com.canopyio.CanopyDirectClient
import com.canopyio.ui.CanopyAccount
import com.canopyio.ui.CanopyAccountOptions

@Composable
fun AccountScreen(client: CanopyDirectClient, showSignIn: () -> Unit) {
    CanopyAccount(
        client,
        options = CanopyAccountOptions(returnUrl = "com.example.app:/sso"),
    ) { _ ->
        // SESSION_ENDED or SIGNED_OUT_EVERYWHERE: the form says so and goes
        // nowhere, so the app moves on.
        showSignIn()
    }
}
```

- `CanopyAccountOptions` sets `language`, `initialScreen` (`CanopyAccountStart.SECURITY`, the default, or `PROFILE`), `returnUrl` (without it no provider is offered to link) and `onScreenChange`. `appearance` is the sign-in form's `CanopyFormAppearance`.
- `onOutcome` is called once, on the main thread: `CanopyAccountOutcome.SESSION_ENDED` when there is no session or it ends while the form is open, `SIGNED_OUT_EVERYWHERE` when the person signs out everywhere with this device included. Every other refusal stays inside the form. There is no **Cancel**: the app's own navigation leaves it. In an app built with views, `CanopyAccountView(context)`.

### A form of your own

An app that must draw its own screens calls `CanopyDirectClient` and never the routes: `signInWithPassword`, `signInWithEmailCode` (after `requestEmailCode`), `signInWithPasskey` and `signUp` each answer a `SignInStep` (`signInWithSso` and `signInWithSocial` open a Custom Tab and answer a `DirectSignInResult`), and a `when` over it needs every case: `SignedIn`, `MfaRequired` (`verifyMfaCode`, `verifyMfaWebAuthn`), `MfaEnrollmentRequired` (`enrollTotp`, `enrollWebAuthn`), `ProfileCompletionRequired` (`completeProfile`; no session until it answers) and `VerifyEmail`. `getConfig()` says which ways in to offer, `solveCaptcha()` answers a required CAPTCHA, and a refusal's `signupFieldProblems` names each refused field. The account screens use `getProfile`, `updateProfile`, `getSecurity`, the `stepUpWith…` calls and the rest; the client holds a step-up proof in memory only.
