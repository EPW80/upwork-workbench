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
import { AuthError } from "@/lib/errors";
import { readVault, updateVault, type VaultData } from "@/lib/mcp/vault";

export class WorkbenchOAuthProvider implements OAuthClientProvider {
  constructor(
    private readonly assertActive: () => void = () => {},
    private verifier?: string,
    private readonly redemption?: string,
  ) {}

  private check(vault: VaultData) {
    this.assertActive();
    if (this.redemption && vault.redeeming !== this.redemption) {
      throw new AuthError("This sign-in was superseded. Start again.");
    }
  }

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
      this.check(vault);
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
      this.check(vault);
      vault.tokens = tokens;
      if (ctx?.issuer) vault.lastIssuer = ctx.issuer;
    });
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    this.authorizationUrl = authorizationUrl;
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    this.verifier = codeVerifier;
  }

  async persistAttempt() {
    const state = this.lastState;
    const verifier = this.verifier;
    if (!state || !verifier || this.authorizationUrl?.searchParams.get("state") !== state) {
      throw new AuthError("Upwork did not return a complete sign-in attempt.");
    }
    await updateVault((vault) => {
      this.check(vault);
      vault.redeeming = undefined;
      vault.oauthState = state;
      vault.codeVerifier = verifier;
      vault.pendingAuth = { state, startedAt: Date.now() };
    });
  }

  async codeVerifier(): Promise<string> {
    if (!this.verifier) throw new Error("Missing PKCE code verifier");
    return this.verifier;
  }

  async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
    await updateVault((vault) => {
      this.check(vault);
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
      this.check(vault);
      if (scope === "all" || scope === "tokens") vault.tokens = undefined;
      if (scope === "all" || scope === "client") vault.clients = {};
      if (scope === "all" || scope === "verifier") this.verifier = undefined;
      if (scope === "all" || scope === "discovery") vault.discovery = undefined;
    });
  }
}
