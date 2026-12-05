# Android app: `com.canopy-io:canopy-android`

An Android app signs in through Hosted Login as a **public** OAuth client: it has a client ID and no secret, opens Canopy's hosted sign-in in a Custom Tab, and PKCE binds the answer to the app that asked. The Kotlin library `com.canopy-io:canopy-android`, from Maven Central, runs all of it: the Custom Tab, PKCE, the code exchange and the ID token's checks, the session encrypted under an Android Keystore key, refresh, sign-out and permission checks. Never put the sign-in in a `WebView`, and never build the OAuth flow beside it.

Android 7.0 (API level 24) or later. Its calls are suspend functions: call them from a coroutine. Installing it adds `kotlinx-coroutines` and AndroidX Browser, for the Custom Tab.

## Set up, once per Environment

1. In the Developer Console, open **Access Control → Integrations → OAuth Clients** and click **Register OAuth Client**. Set **Client Type** to **Public** (it cannot change later) and give it a **Name**, such as `Android app`. Under **Redirect URIs**, type the app's redirect address and click **Add URI**. Under **Post-logout redirect URLs**, type the app's sign-out address and click **Add URL**: without one, sign-out still ends the person's Canopy session, but leaves them on Canopy's signed-out page to close the Custom Tab themselves. Under **Scopes**, tick each scope the app will ask for beyond `profile` and `email`, which start ticked (`openid` is always included): `permissions` when the app passes it in `scopes`. A scope the client does not hold is refused with `invalid_scope` before the sign-in page opens. Click **Register** and copy the **Client ID**; a public client has no secret.
2. Click the client's row: the **OAuth Client Details** drawer's **Credentials** show the **Issuer** the app is configured with, and **Edit client** changes the addresses and the scopes later. Over the API, `POST /api/v1/oauth-clients` with `"client_type": "public"`, `redirect_uris`, `post_logout_redirect_uris` and `scopes` registers the same client in one call.

The addresses are matched exactly, with no wildcards:

- **A private-use scheme** in reverse-domain form, a colon and a single slash: `com.example.app:/callback` for the sign-in, `com.example.app:/signed-out` for sign-out. Use a scheme that is yours alone, such as the application id, so no other app receives the answer. The scheme takes letters, digits, `+`, `-` and `.` only: leave out an underscore.
- **An `https` App Link** your app is verified for. On the Environment's custom auth domain Canopy hosts the address and the file that verifies it: `https://auth.example.com/app/<client_id>/callback` for the sign-in, `https://auth.example.com/app/<client_id>/signed-out` for sign-out ("A verified link on a custom auth domain" below).

Which one: when the Environment has an active custom auth domain, use the App Link. Android hands it only to the app the domain names, signed with a certificate the domain lists, where any app on the phone can claim a private-use scheme. Otherwise use the private-use scheme, which works on every Environment.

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
    implementation("com.canopy-io:canopy-android:0.2.1")
}
```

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
                // Forgets the session even when a later step fails.
                canopy.signOut()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                // Only a failure before the session was forgotten (Canopy
                // could not be reached) leaves the person signed in.
                if (canopy.isSignedIn()) {
                    _message.value = "Could not sign out. Check the connection and try again."
                }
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
- Signs out of both halves: `signOut()` forgets the session, revokes its refresh token, then opens Canopy's end-session page in a Custom Tab with the ID token as the hint, so the next sign-in asks for the person again. A sign-in or refresh that finishes after a sign-out never undoes it. Clearing the app's own state instead leaves the person's Canopy session in the browser, and the next sign-in comes straight back with no form.
- Batches permission checks and holds their answers, and the organizations list, until the token changes.

## How long a session lasts

A public client's session ends a fixed time after sign-in, however often it refreshes: 30 days by default, set per Environment as **Public app session lifetime** on the **Tokens** tab of **Tokens & Keys**. Then the next refresh answers `invalid_grant`, `getAccessToken()` answers `null`, `onSessionEnd` fires and the snapshot reads `SIGNED_OUT` with that error: show the sign-in screen.

## Errors

Every failure is a `CanopyError`:

- `CanopyError.Cancelled`: the person closed the Custom Tab. Not an error to show: leave the sign-in button where it was. Closing it at sign-out ends nothing more; the session was already forgotten.
- `CanopyError.Refused`: Canopy answered and refused, or the client refused what it was handed. Branch on `code`: an OAuth error (`invalid_grant`, `invalid_scope`, `login_required`), the API's code (`request.rate_limited`, with `retryAfterSeconds`), or the client's own (`state_mismatch`: the answer was for a sign-in this client did not start; `invalid_token`: the ID token failed its checks; `invalid_issuer`: the discovery document cannot be used, so check the issuer; `server_error`; `session_changed`: the person signed out while a sign-in or refresh was finishing, and nothing was kept). `needsSignIn` is true for `login_required`, `interaction_required` and `consent_required`, the answers to a `Prompt.NONE` sign-in that needs the person: show the sign-in button, never retry silently.
- `CanopyError.Unreachable`: no answer could be read from `url` (no network, or an answer that did not decode). Nothing changed; offer to try again.
- `CanopyError.UnsupportedRedirectUri`: the redirect or post-logout address cannot receive an answer on Android (an `http` address, for example). Use a private-use scheme or a verified App Link.
- `restoreSession()` throws the store's own error, not a `CanopyError`, when the stored session cannot be read; the session stays unread and `LOADING`, and the next call that needs it reads again (and throws that error if it still cannot).
