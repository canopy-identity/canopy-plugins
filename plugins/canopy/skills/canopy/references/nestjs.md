# NestJS: @canopy-io/nestjs

```bash
npm install @canopy-io/nestjs
```

Requires NestJS 10 or 11. `@canopy-io/node` comes with it.

## Register the module

Register it once, in the root module, with `isGlobal: true`. Guarded controllers usually live in feature modules, and the guards there resolve the module's providers only when it is global; without it the application refuses to start.

`verify` is required: the module builds a `TokenVerifier` at startup. Name the Environment (`environmentId`), or `issuer` on a custom auth domain or self-hosted instance. A backend that reaches Canopy at a different address than the one its tokens name passes `issuer` as the token's `iss` reads plus `jwksUri` at the address it can reach ([node.md](node.md)). Add `audience`: your OAuth `client_id` for Hosted Login, the Environment's id for the Direct API, or both as a list. Name only your own. An outside app's tokens are signed with the same Environment keys, and `CanopyTokenGuard` answers them `401` whatever `audience` lists (`token.third_party_app_not_allowed`); never set `verify.allowThirdPartyAppTokens` on your own API.

```ts
import { Module } from "@nestjs/common";
import { CanopyModule } from "@canopy-io/nestjs";

interface AuthedRequest {
  canopyToken?: { sub: string };
  params?: Record<string, string>;
}

@Module({
  imports: [
    CanopyModule.forRoot<AuthedRequest>({
      // Guards in every feature module resolve from this one registration.
      isGlobal: true,
      apiKey: process.env.CANOPY_API_KEY,
      verify: {
        environmentId: process.env.CANOPY_ENVIRONMENT_ID ?? "",
        // Hosted Login tokens name your OAuth client id; Direct API tokens
        // name the Environment's id. To accept both, list both.
        audience:
          process.env.CANOPY_OAUTH_CLIENT_ID ??
          process.env.CANOPY_ENVIRONMENT_ID,
      },
      resolveIdentity: (request) => request.canopyToken?.sub,
      resolveNode: (request) => request.params?.["nodeId"],
    }),
  ],
})
export class AppModule {}
```

When configuration is injectable, use `forRootAsync`:

```ts
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { CanopyModule } from "@canopy-io/nestjs";

interface AuthedRequest {
  canopyToken?: { sub: string };
  params?: Record<string, string>;
}

@Module({
  imports: [
    CanopyModule.forRootAsync<AuthedRequest>({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        apiKey: config.getOrThrow<string>("CANOPY_API_KEY"),
        verify: {
          environmentId: config.getOrThrow<string>("CANOPY_ENVIRONMENT_ID"),
          // A Direct API token names the Environment.
          audience: config.getOrThrow<string>("CANOPY_ENVIRONMENT_ID"),
        },
        resolveIdentity: (request) => request.canopyToken?.sub,
        resolveNode: (request) => request.params?.["nodeId"],
      }),
    }),
  ],
})
export class AppModule {}
```

The two resolvers tell the guard **who** is asking and **where**. Take both from trusted sources: the identity from a verified token, the node from the route or from your own records, never from a header the caller sets freely.

## Guard routes

If Canopy issues the application's tokens and there is no auth layer yet, `CanopyTokenGuard` is that layer: it verifies the bearer token locally and puts the claims on `request.canopyToken`. **Order matters**: it must run before `CanopyGuard`.

```ts
import { Controller, Get, Post, UseGuards } from "@nestjs/common";
import {
  CanopyGuard,
  CanopyTokenGuard,
  RequirePermission,
} from "@canopy-io/nestjs";

@Controller("nodes/:nodeId/reports")
@UseGuards(CanopyTokenGuard, CanopyGuard)
export class ReportsController {
  // Does the identity hold reports.view at :nodeId, or above it?
  @Get()
  @RequirePermission("reports.view")
  list() {
    return [];
  }

  @Post(":reportId/publish")
  @RequirePermission("reports.publish")
  publish() {
    return { published: true };
  }

  // Anywhere in the Environment: for showing a menu item, never for a
  // resource that belongs to a node.
  @Get("menu")
  @RequirePermission("reports.view", { scope: "app_wide" })
  menu() {
    return { showReports: true };
  }
}
```

- A route without `@RequirePermission` passes through `CanopyGuard`. A requirement on a handler wins over one on its controller.
- Already running Passport or your own JWT middleware? Skip `CanopyTokenGuard`, and point `resolveIdentity` at where your layer puts the verified subject. `CanopyGuard` then reads the `Authorization: Bearer` token's payload to find an AI agent acting for the person (a `delegated` token is refused `403` `acting_agent_not_granted` without `@AllowDelegatedTokens()`); a token that arrives another way, such as a cookie, needs the claims your layer verified attached at `request.canopyToken` (or the module's `attachTokenAs`).
- Registering `CanopyGuard` globally: register the authentication guard globally too, **before** it, or every route answers `403`. Global guards run in registration order.
- `scope: "org"`: for Environments with organizations on. The guard evaluates at the `org_id` on the verified token; no `resolveNode` needed. A token with no `org_id` is denied, staff included: staff (`org_scope: "all"`) enter an organization with `switch-organization` first, and the guard never takes it from the route. Inside an organization that refuses staff, a role at the Environment root grants nothing, for anyone, members included: a check only such a role would allow answers `403` with `staff_entry_refused`. See [access-models.md](access-models.md).

### Routes that machines call

A machine client's `client_credentials` token (`type: "service"`) answers `401` from `CanopyTokenGuard` unless the route or controller carries `@AllowServiceTokens()`, and the module's `verify.serviceAudience` names the audience the API answers to (the token's `aud`). There `CanopyGuard` evaluates the client's own grants, chosen from the verified claims and read with `oauth_client.view`; `resolveIdentity: (request) => request.canopyToken?.sub` serves both kinds, because a service token's `sub` is the client's `client_id`.

```ts
import { Controller, Post, UseGuards } from "@nestjs/common";
import {
  AllowServiceTokens,
  CanopyGuard,
  CanopyTokenGuard,
  RequirePermission,
} from "@canopy-io/nestjs";

@Controller("imports")
@UseGuards(CanopyTokenGuard, CanopyGuard)
@AllowServiceTokens()
export class ImportsController {
  // A machine client pinned to an organization acts in its org_id.
  @Post("orders")
  @RequirePermission("orders.import", { scope: "org" })
  importOrders() {
    return { accepted: true };
  }
}
```

- Put `@AllowServiceTokens()` only on routes built for machines. Read `request.canopyToken.type` in the handler when people and machines should be treated differently.

### Routes an AI agent calls

An AI agent presents its own token (`type: "agent"`) or one it obtained to act for a person (`type: "delegated"`; see [node.md](node.md), "AI agents"). `CanopyTokenGuard` refuses each unless the route or controller carries `@AllowAgentTokens()` or `@AllowDelegatedTokens()`, and accepts it only for the Environment `verify.environmentId` names, which its `aud` states. On an agent's own token `CanopyGuard` evaluates the agent's own grants; on a delegated one it evaluates the person (`resolveIdentity` still reads `sub`) and the agent in `act.sub` at the same node, and allows only when both hold the permission.

```ts
import { Controller, Get, Post, UseGuards } from "@nestjs/common";
import {
  AllowAgentTokens,
  AllowDelegatedTokens,
  CanopyGuard,
  CanopyTokenGuard,
  RequirePermission,
} from "@canopy-io/nestjs";

@Controller("tickets")
@UseGuards(CanopyTokenGuard, CanopyGuard)
export class TicketsController {
  // A person, or an agent acting for one: both must hold tickets.read here.
  @Get()
  @AllowDelegatedTokens()
  @RequirePermission("tickets.read", { scope: "org" })
  list() {
    return [];
  }

  // The agent on its own answers from its own roles; acting for a person,
  // from both. The node comes from resolveNode, here the :nodeId parameter.
  @Post(":nodeId/triage")
  @AllowAgentTokens()
  @AllowDelegatedTokens()
  @RequirePermission("tickets.triage")
  triage() {
    return { triaged: true };
  }
}
```

- Put `@AllowAgentTokens()` and `@AllowDelegatedTokens()` only where an agent may act. Read `delegation(request.canopyToken)` from `@canopy-io/node` to record which agent acted.
- The guard reads the agent's grants from `GET /api/v1/agents/:id/grants`: the module's API key needs `rbac.view_assignments`.
- A suspend revokes no token already issued: it stays valid until it expires. The agent's grants come back empty, held for at most a minute, or dropped at once when the `agent.suspended` webhook reaches `applyEvent`, so the guard answers `403` from then on.

### Reading a custom claim

An Environment can map facts of its own onto the token (Console: Tenant → Tokens & Keys → Custom claims): a `plan` from the identity's metadata, say. `CanopyTokenRequest<TCustom>` types the request `CanopyTokenGuard` attached the claims to, with the custom claims named and optional: one that is not stored, or did not fit (`custom_claims_overflow`), is absent, which is "not set", never a pass.

```ts
import {
  Controller,
  ForbiddenException,
  Get,
  Req,
  UseGuards,
} from "@nestjs/common";
import { CanopyTokenGuard, type CanopyTokenRequest } from "@canopy-io/nestjs";

interface PlanClaims {
  plan?: "free" | "pro";
}

@Controller("exports")
@UseGuards(CanopyTokenGuard)
export class ExportsController {
  @Get("quarterly")
  quarterly(@Req() request: CanopyTokenRequest<PlanClaims>) {
    if (request.canopyToken?.plan !== "pro") {
      throw new ForbiddenException("The quarterly export needs the Pro plan.");
    }

    return { rows: [] };
  }
}
```

### When the node is on a row

`resolveNode` reads the request, synchronously, and is set once for the module, so `@RequirePermission` cannot check at a node your database stores on the resource: a document whose `node_id` is a column on its row. Inject the authorizer the guard uses (`CANOPY_AUTHORIZER`) and check in the handler, after loading the row:

```ts
import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CANOPY_AUTHORIZER, type LocalAuthorizer } from "@canopy-io/nestjs";
import { authorizationErrorStatus, type LocalDecision } from "@canopy-io/node";

interface DocumentRow {
  id: string;
  node_id: string;
}

export abstract class DocumentsRepository {
  abstract findById(id: string): Promise<DocumentRow | null>;
  abstract publish(document: DocumentRow): Promise<DocumentRow>;
}

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(CANOPY_AUTHORIZER) private readonly authorizer: LocalAuthorizer,
    private readonly documents: DocumentsRepository,
  ) {}

  // identityId is the verified token's `sub`, never a value the caller sends.
  async publish(identityId: string, documentId: string): Promise<DocumentRow> {
    const document = await this.documents.findById(documentId);

    if (!document) {
      throw new NotFoundException();
    }

    let decision: LocalDecision;

    try {
      decision = await this.authorizer.evaluate({
        identity_id: identityId,
        permission: "documents.publish",
        node_id: document.node_id,
      });
    } catch (error) {
      // The status CanopyGuard answers: 503 or 500 when undecided, 403 for
      // an identity Canopy does not know.
      const { status, message } = authorizationErrorStatus(error);

      throw new HttpException(message, status);
    }

    if (!decision.allowed) {
      throw new ForbiddenException();
    }

    return this.documents.publish(document);
  }
}
```

- The check answers from the same cached grants and hierarchy as the guard's. `decision.reason`, `decision.deny_id` and `decision.organization_id` say why it refused.
- A check that cannot be decided throws, and so does one for a subject Canopy does not know. `authorizationErrorStatus` from `@canopy-io/node` maps the error to the status the guard answers for it (`403`, `503` or `500`); never collapse it into a `403`.
- The module's `onDecision` / `onDenied` hooks hear this check too: they are set on the authorizer the guard and the handler share.

## What each status means

`CanopyGuard` never lets an undecided request through:

- `403`: no identity, no node for a `node` check, a node Canopy does not have (an id edited in the URL, read for once more first), no organization for an `org` check, the permission is not held on the node's lineage or a deny refuses it, the node is inside an organization that refuses staff and only a role at the Environment root would allow it, or the identity is unknown to Canopy.
- `503`: Canopy could not be reached, rate-limited the read, or answered `5xx`. Nothing was decided. Do not map it to `403`.
- `500`: the API key was rejected, a scoped key lacks a scope the check reads (Canopy refuses that read `403 authorization.denied`), a grant names a node the hierarchy does not contain, Canopy's address answered with a redirect (set `baseUrl` to the final address), or Canopy describes the grants with an authorization model this version does not know (`authorizer.model_version_unknown`). The integration is broken; alert on it. Canopy answers model 3 for a person holding a role at the Environment root while an organization of the Environment refuses staff, so use `@canopy-io/nestjs` 0.10.0 or later (`@canopy-io/node` 0.29.0).
- Every `403` reaches the module's `onDecision` / `onDenied` hooks once, with `decision.reason`: `identity_missing` (with an empty `identity_id`), `node_missing`, `node_unknown`, `org_missing`, `identity_unknown`, or a refusal on the grants (`permission_not_held`, `outside_grants`, `expired`, `not_yet_effective`, `acting_agent_not_granted`, `denied` with the deny in `decision.deny_id`, `staff_entry_refused` with the refusing organization in `decision.organization_id`). The `503` and `500` cases reach neither hook: nothing was decided.
- `CanopyTokenGuard`: `401` for any rejected token (the reason is on `error.cause`, for logs), `503` when the signing keys cannot be fetched.

Answers are cached for at most 60 seconds (`authorizationTtlMs`, up to 300 000). That is how long a revoked permission can keep working. A refresh revalidates the held grants and hierarchy, and Canopy answers `304` when nothing changed, so never raise `authorizationTtlMs` to save calls. For one high-value operation, ask the API directly:

```ts
import { Injectable } from "@nestjs/common";
import { InjectCanopy, type Canopy } from "@canopy-io/nestjs";

@Injectable()
export class PaymentsService {
  constructor(@InjectCanopy() private readonly canopy: Canopy) {}

  async mayRelease(identityId: string, nodeId: string): Promise<boolean> {
    const { allowed } = await this.canopy.permissions.evaluate({
      identity_id: identityId,
      permission: "payments.release",
      scope: "node",
      node_id: nodeId,
    });

    return allowed;
  }
}
```

## The API key

A `full_access` key needs nothing more. A **scoped** key must list `identity.view` (a person's grant roots) and `hierarchy.view` (the hierarchy, for node checks), plus `oauth_client.view` where routes admit service tokens and `rbac.view_assignments` where they admit agent or delegated tokens. A read the key lacks the scope for is refused with `403`, so every guarded route that needs it answers `500`, not a silent `403`.
