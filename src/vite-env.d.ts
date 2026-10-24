/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_UPSTASH_REDIS_REST_URL?: string;
  readonly VITE_UPSTASH_REDIS_REST_TOKEN?: string;
  readonly VITE_VAPID_PUBLIC_KEY?: string;
  readonly VITE_ODDS_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
