export const STOAT_HOST = "stoat.chat";
const STOAT_API = "https://api.stoat.chat";

/** App `stoat.json` endpoint format */
export interface AppConfig {
  api: string;
}

/**
 * Fetch env var by name, optionally only when in dev mode.
 * Also prevents compiler from optimizing out injected strings in Docker
 */
const getEnv = (name: string, devOnly?: boolean) =>
  !devOnly || import.meta.env.DEV
    ? (import.meta.env[name] as string)
    : undefined;

/** If host is Stoat, normalize to STOAT_HOST, else return host */
export const normalizeHost = (host: string) =>
  [
    // historically...
    "api.revolt.chat",
    "beta.revolt.chat",
    "revolt.chat",
    // ... and now:
    "api.stoat.chat",
    "beta.stoat.chat",
  ].includes(host)
    ? STOAT_HOST
    : host;

const isStoatOfficialAPI = (api: string) =>
  [
    "https://api.revolt.chat",
    "https://api.stoat.chat",
    "https://stoat.chat/api",
    "https://beta.stoat.chat/api",
    "canary-api.stoat.chat",
  ].includes(api);

const DEFAULT_HOST = normalizeHost(
  getEnv("VITE_DEV_HOST", true) || getEnv("VITE_HOST") || STOAT_HOST,
);

const DEFAULT_API_URL =
  getEnv("VITE_DEV_API_URL", true) || getEnv("VITE_API_URL") || STOAT_API;

if (!isStoatOfficialAPI(DEFAULT_API_URL) && DEFAULT_HOST === STOAT_HOST)
  console.error("VITE_HOST required when VITE_API_URL is set!");

export default {
  /** Default instance (without the protocol) */
  DEFAULT_HOST,
  /** API URL of default instance */
  DEFAULT_API_URL,
  /** WS server override for development */
  DEV_WS_URL: getEnv("VITE_DEV_WS_URL"),
  /** Media server override for development */
  DEV_MEDIA_URL: getEnv("VITE_DEV_MEDIA_URL"),
  /** Proxy server override for development */
  DEV_PROXY_URL: getEnv("VITE_DEV_PROXY_URL"),
  /** Gifbox server origin override for development */
  DEV_GIFBOX_URL: getEnv("VITE_DEV_GIFBOX_URL"),
  /**
   * Gifbox API key for self-hosted instances
   */
  GIFBOX_API_KEY: getEnv("VITE_GIFBOX_API_KEY"),
  /**
   * Konkord: RNNoise worklet and model, from our own address (public/rnnoise):
   * the script policy of the site blocks the package's default on jsDelivr, and
   * then there is no noise suppression at all
   */
  RNNOISE_WORKLET_CDN_URL:
    getEnv("VITE_RNNOISE_WORKLET_CDN_URL") ||
    `${typeof location === "undefined" ? "" : location.origin}/rnnoise/`,
  /**
   * Konkord: DPDFNet2 asset host, a folder serving dpdfnet2_48khz_hr.onnx and
   * onnxruntime-web's ort-wasm-simd-threaded.wasm. Blank uses Hugging Face and jsDelivr.
   */
  DPDFNET_ASSETS_URL: getEnv("VITE_DPDFNET_ASSETS_URL"),
  /**
   * Konkord: voice gateway URL. Blank disables Konkord voice and always uses Stoat's.
   */
  KONKORD_VOICE_URL: getEnv("VITE_KONKORD_VOICE_URL"),
  /**
   * Konkord: invite code behind /convite, the one link to send friends (it
   * leads through signing up or in, then into the server). Our server's invite
   * (it doesn't expire) unless VITE_KONKORD_INVITE says otherwise.
   */
  KONKORD_INVITE: getEnv("VITE_KONKORD_INVITE"),
  /**
   * Session ID to set during development.
   */
  DEVELOPMENT_SESSION_ID: getEnv("VITE_SESSION_ID", true),
  /**
   * Token to set during development.
   */
  DEVELOPMENT_TOKEN: getEnv("VITE_TOKEN", true),
  /**
   * User ID to set during development.
   */
  DEVELOPMENT_USER_ID: getEnv("VITE_USER_ID", true),
};
