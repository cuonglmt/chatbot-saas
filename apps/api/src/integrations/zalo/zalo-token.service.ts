import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/services/prisma.service';

/**
 * Manages Zalo OA access tokens.
 * Zalo tokens expire after ~25 hours and must be refreshed using refresh_token.
 *
 * Tokens are stored in Organization.settings.zaloTokens to persist across restarts.
 */
@Injectable()
export class ZaloTokenService {
  private readonly logger = new Logger(ZaloTokenService.name);
  private readonly appId: string;
  private readonly appSecret: string;

  // In-memory cache per OA ID
  private tokens = new Map<
    string,
    { accessToken: string; refreshToken: string; expiresAt: number }
  >();

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.appId = this.config.get('ZALO_APP_ID', '');
    this.appSecret = this.config.get('ZALO_APP_SECRET', '');
  }

  /**
   * Get a valid access token for a Zalo OA.
   * Auto-refreshes if expired or about to expire (< 1 hour buffer).
   */
  async getAccessToken(oaId: string): Promise<string> {
    const cached = this.tokens.get(oaId);
    const bufferMs = 60 * 60 * 1000; // 1 hour buffer

    if (cached && cached.expiresAt > Date.now() + bufferMs) {
      return cached.accessToken;
    }

    // Try to load from DB
    if (!cached) {
      const loaded = await this.loadFromDb(oaId);
      if (loaded && loaded.expiresAt > Date.now() + bufferMs) {
        this.tokens.set(oaId, loaded);
        return loaded.accessToken;
      }
      if (loaded) {
        this.tokens.set(oaId, loaded);
      }
    }

    // Need to refresh
    const current = this.tokens.get(oaId);
    if (!current?.refreshToken) {
      throw new Error(
        `No refresh token available for Zalo OA ${oaId}. Please set ZALO_OA_REFRESH_TOKEN or initialize via /api/v1/zalo/init-token`,
      );
    }

    return this.refresh(oaId, current.refreshToken);
  }

  /**
   * Refresh access token using refresh_token.
   * Zalo refresh endpoint: POST https://oauth.zaloapp.com/v4/oa/access_token
   */
  async refresh(oaId: string, refreshToken: string): Promise<string> {
    this.logger.log(`Refreshing Zalo token for OA ${oaId}`);

    const resp = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: this.appSecret },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        app_id: this.appId,
        grant_type: 'refresh_token',
      }),
    });

    const data = await resp.json();

    if (data.error) {
      this.logger.error(`Zalo token refresh failed: ${data.error} - ${data.message}`);
      throw new Error(`Zalo token refresh failed: ${data.message || data.error}`);
    }

    const newTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in || 90000) * 1000, // expires_in is in seconds
    };

    this.tokens.set(oaId, newTokens);
    await this.saveToDb(oaId, newTokens);

    this.logger.log(
      `Zalo token refreshed for OA ${oaId}, expires in ${Math.round((newTokens.expiresAt - Date.now()) / 3600000)}h`,
    );
    return newTokens.accessToken;
  }

  /**
   * Initialize tokens from env vars or manual input.
   * Called once on first setup or when tokens are manually provided.
   */
  async initializeToken(oaId: string, accessToken: string, refreshToken: string): Promise<void> {
    const tokens = {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000, // Assume 24h from now
    };
    this.tokens.set(oaId, tokens);
    await this.saveToDb(oaId, tokens);
    this.logger.log(`Zalo tokens initialized for OA ${oaId}`);
  }

  /**
   * Load tokens from Organization.settings.zaloTokens
   */
  private async loadFromDb(
    oaId: string,
  ): Promise<{ accessToken: string; refreshToken: string; expiresAt: number } | null> {
    try {
      // Store tokens in first org's settings (single-tenant for now)
      const org = await this.prisma.organization.findFirst({ select: { settings: true } });
      const settings = (org?.settings as any) || {};
      const zaloTokens = settings.zaloTokens || {};
      const tokenData = zaloTokens[oaId];
      if (tokenData?.accessToken && tokenData?.refreshToken) {
        return tokenData;
      }
    } catch (e) {
      this.logger.warn(`Failed to load Zalo tokens from DB: ${e}`);
    }
    return null;
  }

  /**
   * Save tokens to Organization.settings.zaloTokens
   */
  private async saveToDb(
    oaId: string,
    tokens: { accessToken: string; refreshToken: string; expiresAt: number },
  ): Promise<void> {
    try {
      const org = await this.prisma.organization.findFirst({
        select: { id: true, settings: true },
      });
      if (!org) return;

      const settings = (org.settings as any) || {};
      const zaloTokens = settings.zaloTokens || {};
      zaloTokens[oaId] = tokens;

      await this.prisma.organization.update({
        where: { id: org.id },
        data: { settings: { ...settings, zaloTokens } },
      });
    } catch (e) {
      this.logger.warn(`Failed to save Zalo tokens to DB: ${e}`);
    }
  }

  /**
   * Auto-refresh tokens every 23 hours (Zalo tokens expire after 25h).
   */
  @Cron('0 0 */23 * * *', { name: 'zalo-token-refresh' })
  async autoRefreshTokens() {
    const bufferMs = 2 * 60 * 60 * 1000; // 2 hour buffer
    let refreshed = 0;

    for (const [oaId, tokenData] of this.tokens.entries()) {
      if (!tokenData.refreshToken) continue;
      if (tokenData.expiresAt > Date.now() + bufferMs) continue;

      try {
        await this.refresh(oaId, tokenData.refreshToken);
        refreshed++;
      } catch (e: any) {
        this.logger.error(`Auto-refresh failed for OA ${oaId}: ${e.message}`);
      }
    }

    if (refreshed > 0) {
      this.logger.log(`Auto-refreshed ${refreshed} Zalo OA tokens`);
    }
  }

  /**
   * Initialize from env vars on module startup
   */
  async onModuleInit() {
    const oaConfigs = this.config.get('ZALO_OA_CONFIGS', '');
    if (!oaConfigs) return;

    try {
      // Format: [{"oaId":"123","refreshToken":"abc"},...]
      const configs = JSON.parse(oaConfigs);
      for (const cfg of configs) {
        if (cfg.oaId && cfg.refreshToken) {
          const loaded = await this.loadFromDb(cfg.oaId);
          if (!loaded) {
            this.tokens.set(cfg.oaId, {
              accessToken: '',
              refreshToken: cfg.refreshToken,
              expiresAt: 0,
            });
            this.logger.log(`Loaded Zalo OA config for ${cfg.oaId} (will refresh on first use)`);
          }
        }
      }
    } catch (e) {
      this.logger.warn(`Invalid ZALO_OA_CONFIGS: ${e}`);
    }
  }
}
