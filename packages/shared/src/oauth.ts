import { z } from "zod";

export const oauthTokenEndpointAuthMethodSchema = z.enum([
  "none",
  "client_secret_post",
  "client_secret_basic",
]);
export type OAuthTokenEndpointAuthMethod = z.infer<typeof oauthTokenEndpointAuthMethodSchema>;

export const oauthRegisterInputSchema = z.object({
  client_name: z.string().trim().min(1).max(200).optional(),
  redirect_uris: z.array(z.string().trim().min(1).max(4000)).min(1).max(20),
  grant_types: z.array(z.string().trim().min(1).max(64)).max(10).optional(),
  response_types: z.array(z.string().trim().min(1).max(64)).max(10).optional(),
  token_endpoint_auth_method: oauthTokenEndpointAuthMethodSchema.optional().default("none"),
  scope: z.string().trim().max(500).optional(),
});
export type OAuthRegisterInput = z.infer<typeof oauthRegisterInputSchema>;

export const oauthAuthorizeParamsSchema = z.object({
  client_id: z.string().trim().min(1).max(200),
  redirect_uri: z.string().trim().min(1).max(4000),
  response_type: z.string().trim().min(1).max(64),
  code_challenge: z.string().trim().min(43).max(128),
  code_challenge_method: z.string().trim().min(1).max(32),
  state: z.string().max(16384).optional(),
  scope: z.string().trim().max(500).optional(),
  resource: z.string().trim().max(4000).optional(),
});
export type OAuthAuthorizeParams = z.infer<typeof oauthAuthorizeParamsSchema>;

export const oauthConsentDecisionInputSchema = oauthAuthorizeParamsSchema.extend({
  decision: z.enum(["approve", "deny"]),
});
export type OAuthConsentDecisionInput = z.infer<typeof oauthConsentDecisionInputSchema>;

export const oauthConsentInfoSchema = z.object({
  clientId: z.string(),
  clientName: z.string(),
  redirectUri: z.string(),
  redirectHost: z.string(),
  scope: z.string(),
  resource: z.string().nullable(),
  user: z.object({
    name: z.string(),
    email: z.string(),
  }),
});
export type OAuthConsentInfo = z.infer<typeof oauthConsentInfoSchema>;

export const oauthAuthorizedAppItemSchema = z.object({
  clientId: z.string(),
  clientName: z.string(),
  redirectUris: z.array(z.string()),
  scope: z.string(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
  activeTokenCount: z.number().int().min(0),
});
export type OAuthAuthorizedAppItem = z.infer<typeof oauthAuthorizedAppItemSchema>;
