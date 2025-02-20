export interface VerificationOptions {
  cacheTimeout?: number;
  retryAttempts?: number;
  verificationTimeout?: number;
  checkDNS?: boolean;
  checkRelays?: boolean;
  validateSignature?: boolean;
}

export interface VerificationResult {
  identifier: string;
  isValid: boolean;
  pubkey?: string;
  error?: string;
  dnsValid?: boolean;
  relaysValid?: boolean;
  signatureValid?: boolean;
  timestamp: number;
}

export interface BadgeOptions {
  style?: 'modern' | 'classic' | 'minimal';
  size?: 'small' | 'medium' | 'large';
  animation?: 'none' | 'pulse' | 'bounce';
  colors?: {
    background?: string;
    text?: string;
    border?: string;
  };
}

export interface DNSRecord {
  type: string;
  name: string;
  value: string;
  ttl: number;
}

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  expires: number;
}
