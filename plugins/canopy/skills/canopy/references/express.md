# Express, Fastify and other Node backends

There is no package for these frameworks. Build the guard from `TokenVerifier` and `LocalAuthorizer`, the same pieces `@canopy-io/nestjs` uses, and answer failures with `tokenErrorStatus` and `authorizationErrorStatus`, the mapping its guards use: a denial is `403`, an unreachable Canopy is `503`, a broken integration is `500`.

```ts
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  Canopy,
  LocalAuthorizer,
  TokenVerifier,
  authorizationErrorStatus,
  tokenErrorStatus,
  type CanopyTokenClaims,
} from "@canopy-io/node";

const canopy = new Canopy({ apiKey: process.env.CANOPY_API_KEY });
const authorizer = new LocalAuthorizer(canopy.client);
const verifier = new TokenVerifier({
  environmentId: process.env.CANOPY_ENVIRONMENT_ID ?? "",
  // Hosted Login tokens name your OAuth client id; Direct API tokens name
  // the Environment's id. To accept both, list both.
  audience:
    process.env.CANOPY_OAUTH_CLIENT_ID ?? process.env.CANOPY_ENVIRONMENT_ID,
});

interface CanopyLocals {
  claims?: CanopyTokenClaims;
}

// 1. Authenticate: verify the bearer token, never decode it.
export async function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : undefined;

  if (!token) {
    response.sendStatus(401);
    return;
  }

  try {
    // Identity tokens only, by default: admin and staff tokens are refused.
    (response.locals as CanopyLocals).claims = await verifier.verify(token);
    next();
  } catch (error) {
    // 401 when the token is at fault, 503 when the keys could not be read.
    response.sendStatus(tokenErrorStatus(error).status);
  }
}

// 2. Authorize: does the identity hold `permission` at the node `nodeOf` names?
export function requirePermission(
  permission: string,
  nodeOf: (request: Request) => unknown,
) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const claims = (response.locals as CanopyLocals).claims;
    const nodeId = nodeOf(request);

    // No node, or not a single id: denied, never widened to app_wide.
    if (!claims || typeof nodeId !== "string" || nodeId === "") {
      response.sendStatus(403);
      return;
    }

    try {
      const { allowed } = await authorizer.evaluate({
        identity_id: claims.sub,
        permission,
        node_id: nodeId,
      });

      if (allowed) {
        next();
        return;
      }

      response.sendStatus(403);
    } catch (error) {
      // The mapping CanopyGuard uses. Never collapse these into one 403.
      response.sendStatus(authorizationErrorStatus(error).status);
    }
  };
}

const app = express();

app.get(
  "/nodes/:nodeId/reports",
  authenticate,
  requirePermission("reports.view", (request) => request.params["nodeId"]),
  (_request, response) => {
    response.json([]);
  },
);

export default app;
```

Notes:

- Create the verifier and the authorizer **once**, at module level. Per-request instances throw away the key-set and grant caches, which turns every request into network calls.
- `audience` names only your own client's `client_id` or the Environment's id: an outside app's tokens are signed with the same Environment keys, and the verifier refuses them whatever `audience` lists (`token.third_party_app_not_allowed`, a `401`; see [node.md](node.md), "Verifying an access token").
- A scoped API key needs the scopes the authorizer reads with: `identity.view`, `hierarchy.view`, and `oauth_client.view` or `rbac.view_assignments` where a route admits a machine client or an AI agent. A read it lacks is refused `403`, the check rejects with that `CanopyError`, and `authorizationErrorStatus` answers `500`. Log `error.correlationId` with it.
- The node comes from the route or from your own records (the node a document belongs to), never from a query string or header the caller sets freely.
- Fastify, Hono, Koa or a Next.js route handler: the same two steps. Verify the bearer token, then call `authorizer.evaluate`, mapping errors with `authorizationErrorStatus`.
- A route an AI agent may call widens only its own verification, `verify(token, { alsoAllow: ["agent", "delegated"] })`, and spreads `principalOf(claims)` into the check in place of `identity_id: claims.sub`, so the agent's own roles answer for its own token and both the person's and the agent's for a delegated one: see [node.md](node.md), "AI agents".
- Webhook routes need the raw body for the signature check: see [node.md](node.md).
