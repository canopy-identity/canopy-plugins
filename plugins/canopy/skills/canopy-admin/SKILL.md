---
name: canopy-admin
description: Administer a Canopy Account through the Canopy MCP server's tools: roles, permissions, people and their role assignments, the hierarchy, organizations, Environments, webhooks, SSO, MFA and sign-in settings, sign-up fields and people's answers to them. Use when the user asks to change or inspect their Canopy Account, Application or Environment rather than to write code, or when calling the canopy MCP server's tools.
license: MIT
---

# Administering a Canopy Account

The plugin connects two MCP servers:

- **`canopy`**: the account server. One tool per public API operation, named by its operation id (`Api<Area>Controller_<action>`, for example `ApiRolesController_createRole`), plus `whoami`. The first call opens a browser: the user signs in and approves one Environment and what the client may do there. Every call then acts as that person, within that approval; a tool outside it is not offered.
- **`canopy-docs`**: answers questions from Canopy's docs, with no sign-in.

Call `whoami` first when the Account, Application or Environment matters to the answer.

## Pick the tool by its level

Every tool's description starts with its level: the **Account**, the approved **Environment**, or **inside one organization**. Several operations read alike at different levels. Match the level the user means; when they do not say, ask.

| The user means                                   | Tool                                               | Not                                                        |
| ------------------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------- |
| A webhook for events anywhere in the Account     | `ApiAccountWebhooksController_create`              | `ApiWebhooksController_create` (this Environment only)     |
| A webhook for events in this Environment         | `ApiWebhooksController_create`                     | `ApiAccountWebhooksController_create`                      |
| A node (team, department) inside an organization | `ApiOrganizationStructureController_createNode`    | `ApiNodesController_createNode` (the Environment's tree)   |
| A role grant inside an organization              | `ApiOrganizationAccessController_createAssignment` | `ApiAssignmentsController_assignRole`                      |
| MFA or SSO-only sign-in for one organization     | `ApiOrganizationsController_updatePolicy`          | `ApiAuthSettingsController_update` (the whole Environment) |
| An organization's own SAML or OIDC connection    | `ApiOrganizationSsoConnectionController_*`         | `ApiSsoController_*` (connections the Account owns)        |
| A machine client's role                          | `ApiOAuthClientsController_assignRole`             | `ApiAssignmentsController_assignRole` (people)             |
| The phone app an existing OAuth client is        | `ApiOAuthClientsController_update`                 | `ApiOAuthClientsController_create` (a new `client_id`)     |

**Plan.** Creating an organization, switching the organizations container on, requiring MFA (for the Environment or one organization), turning on passkey sign-in and enabling a third social provider in one Environment start on the Starter plan; single sign-on connections, and requiring single sign-on for an organization, start on Pro. Members, roles and nodes inside an organization that already exists, and turning any of these off, are accepted on every plan. A refusal with `403 plan_feature_unavailable` or `409 plan_limit_exceeded` names the plan that lifts it in `data.required_plan`: tell the user and stop. Do not retry, try another tool, or reach the same setting another way.

Use an organization's tools (`ApiOrganization*`) only when the request names an organization. A team, region or department in the Environment's hierarchy is a node, granted with `ApiAssignmentsController_assignRole`, even when the Environment also has organizations.

An organization's policy can only tighten the Environment's. Never change the Environment's settings to do something the user asked for one organization.

## A phone app's identifiers

A phone app returns from sign-in on a verified `https` link only when its public OAuth client names it. Set them with `ApiOAuthClientsController_update` (or `ApiOAuthClientsController_create` for a new client):

- `ios_app`: `team_id` (the Apple developer team that signs the app, ten capital letters and digits) and `bundle_id`.
- `android_app`: `package_name` and `sha256_cert_fingerprints`, the SHA-256 fingerprint of each certificate that signs the app (32 bytes in hex separated by colons). Ask the user for them; never guess or derive one.
- Each is replaced whole, so send every fingerprint that should remain; `null` removes the app. Send `If-Match` with the client's `version`.
- Only a public client may name one: any other answers `400 oauth.phone_app_requires_public_client`. The client type cannot change, so a confidential client's phone app needs a public client of its own.
- The Environment's custom auth domain serves the two files a phone checks from these values within a minute. With no active custom auth domain the values are kept and no file is served: say so, and that the app uses a private-use scheme until the domain is active.
- The return addresses go on the same client: `https://<custom auth domain>/app/<client_id>/callback` in `redirect_uris` and `https://<custom auth domain>/app/<client_id>/signed-out` in `post_logout_redirect_uris`. `redirect_uris` and `post_logout_redirect_uris` are replaced whole too: read the client first and send the addresses it already holds with the new ones.

## Sign-up fields and a person's answers

An Environment's sign-up fields are part of its branding: `signup_fields` in `ApiBrandingController_getBranding` and `ApiBrandingController_updateBranding`.

- The list is sent whole, in order: `email` and `password` always, `first_name` and `last_name` only where the Environment should ask them (`{ "key": "first_name", "required": true }`), and up to 20 fields of its own, each with `key`, `type` (`short_text`, `long_text`, `number`, `dropdown`, `checkbox`), `label` and its settings (`required`, `help_text`, `person_can_see`, `person_can_edit`, `choices`, `max_length`, `min`, `max`, `pattern`, `pattern_message`). `null` returns to email and password alone. Read the list first and send it back with the change, with `If-Match` set to the branding's `version`.
- A field left out of the list is removed, and saving deletes the answers people gave to it: treat it as a removal (below) and say so. A saved field's `key` and `type` cannot change.
- A required field is asked of everyone who has not answered it at their next sign-in, not only of people who sign up after. Say so before marking one required.
- Fields of the Environment's own need hosted page customization on the Account's plan (Starter and up): adding or changing one on Free answers `403 plan_feature_unavailable`. The names are on every plan. A list Canopy refuses answers `400 branding.signup_fields_invalid` with the field named. An OAuth client's own branding cannot carry the list (`400 oauth.client_signup_fields_invalid`).
- A person's answers are the identity's `profile`, by field key, apart from `metadata`. `ApiIdentitiesController_getIdentityDetail` reads them, every field included; `ApiIdentitiesController_updateIdentity` changes only the answers `profile` names (`null` takes an optional one away), with `If-Match` set to the identity's `version`; `ApiIdentitiesController_createIdentity` takes `profile` too. A wrong answer is refused with `400 identity.profile_invalid`. Never write an answer into `metadata`.
- A custom claim reads an answer with source `identity.profile.<key>`, set with `ApiTokenClaimsController_replaceTokenClaims` (read `ApiTokenClaimsController_getTokenClaims` first: it replaces the whole list).

## Parameters people guess wrong

- Load a tool's input schema (through tool search) before its first call. Its name alone does not say which path parameters and body fields it requires, and a call made from the name is refused.
- Ids, not names. Path parameters (`{id}`, `{nodeId}`, `{identityId}`) are ids and always required. Find the id first with the area's list tool.
- A list's text filter is `q`, never `search` or `name`. Paging is `page` and `take`.
- A refused call names the parameter it wanted. Correct that one parameter and call again; do not switch tools.

## Do it in the fewest calls

- One operation often does the whole job. Removing someone from an organization (`ApiOrganizationsController_removeMember`) also removes every role they hold in it; do not remove the roles first.
- A question is answered by reading. When the user asks who holds what, or where, change nothing.
- Make only the writes the request needs. Do not tidy, rename or fix things you notice on the way; mention them instead.
- After several steps that depend on each other (create a node, create a role, grant the role there), pass each step's returned id to the next rather than looking it up again.

## Before a change that removes or replaces something

Deleting, moving a node, replacing a role's permissions, rotating a secret, disabling a connection and switching an Environment's access model take away something that exists. Before one:

1. Preview it where a preview exists: `ApiNodesController_previewMoveNode`, `ApiNodesController_previewDeleteNode`, `ApiRolesController_previewRolePermissions`, `ApiDeniesController_preview`, `ApiOrganizationsController_previewDeleteOrganization`, and the `preview*` tools inside an organization.
2. Tell the user what will change, from the preview, and wait for their yes. Skip this only when they asked for exactly that change in this conversation.

## Retries and other people's changes

- A create sent twice can create two. On a tool that accepts an `Idempotency-Key`, send a new random UUID for each request, never a readable or derived string. Reuse a key only to resend the very call that got no answer: Canopy answers a key it has seen with that first result for 24 hours and does not do the work again, so a key reused for a later request, even an identical one, silently changes nothing.
- On a tool that accepts `If-Match`, send the `version` of the record you just read. A `409` means someone changed it since: read it again and tell the user what changed before trying again.

## When the docs help

For what a setting means or how a feature works, ask `canopy-docs` rather than guessing. For writing application code against Canopy, use the `canopy` skill.
