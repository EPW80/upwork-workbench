import type {
  OAuthClientInformationContext,
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { APP_NAME, oauthRedirectUrl } from "@/lib/config";
import { createOAuthState } from "@/lib/security/oauth-state";
import { readVault, updateVault } from "@/lib/mcp/vault";

export class WorkbenchOAuthProvider implements OAuthClientProvider {
  constructor(private readonly assertActive: () => void = () => {}) {}

  authorizationUrl?: URL;
  lastState?: string;

  get redirectUrl(): string {
    return oauthRedirectUrl();
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Upwork MCP Workbench",
      redirect_uris: [oauthRedirectUrl()],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
      software_id: APP_NAME,
      software_version: "0.1.0",
    };
  }

  async state(): Promise<string> {
    const value = createOAuthState();
    this.lastState = value;
    await updateVault((vault) => {
      this.assertActive();
      vault.oauthState = value;
    });
    return value;
  }

  async clientInformation(
    ctx?: OAuthClientInformationContext,
  ): Promise<StoredOAuthClientInformation | undefined> {
    const vault = await readVault();
    if (ctx?.issuer && vault.clients[ctx.issuer]) {
      return vault.clients[ctx.issuer];
    }
    if (!ctx) {
      const first = Object.values(vault.clients)[0];
      return first;
    }
    return undefined;
  }

  async saveClientInformation(
    clientInformation: StoredOAuthClientInformation,
    ctx?: OAuthClientInformationContext,
  ): Promise<void> {
    const issuer = ctx?.issuer ?? clientInformation.issuer ?? "default";
    await updateVault((vault) => {
      this.assertActive();
      vault.clients[issuer] = clientInformation;
    });
  }

  async tokens(
    ctx?: OAuthClientInformationContext,
  ): Promise<StoredOAuthTokens | undefined> {
    const vault = await readVault();
    if (!vault.tokens) return undefined;
    if (!ctx) return vault.tokens;
    if (!vault.lastIssuer || vault.lastIssuer === ctx.issuer) {
      return vault.tokens;
    }
    return undefined;
  }

  async saveTokens(
    tokens: StoredOAuthTokens,
    ctx?: OAuthClientInformationContext,
  ): Promise<void> {
    await updateVault((vault) => {
      this.assertActive();
      vault.tokens = tokens;
      if (ctx?.issuer) vault.lastIssuer = ctx.issuer;
    });
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    this.authorizationUrl = authorizationUrl;
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    await updateVault((vault) => {
      this.assertActive();
      vault.codeVerifier = codeVerifier;
    });
  }

  async codeVerifier(): Promise<string> {
    const vault = await readVault();
    if (!vault.codeVerifier) {
      throw new Error("Missing PKCE code verifier");
    }
    return vault.codeVerifier;
  }

  async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
    await updateVault((vault) => {
      this.assertActive();
      vault.discovery = state;
    });
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    const vault = await readVault();
    return vault.discovery;
  }

  async invalidateCredentials(
    scope: "all" | "client" | "tokens" | "verifier" | "discovery",
  ): Promise<void> {
    await updateVault((vault) => {
      this.assertActive();
      if (scope === "all" || scope === "tokens") vault.tokens = undefined;
      if (scope === "all" || scope === "client") vault.clients = {};
      if (scope === "all" || scope === "verifier") vault.codeVerifier = undefined;
      if (scope === "all" || scope === "discovery") vault.discovery = undefined;
    });
  }
}

export async function storedOAuthState(): Promise<string | undefined> {
  const vault = await readVault();
  return vault.oauthState;
}
