import { DNSRecord } from '../types';
import fetch from 'node-fetch';

export class DNSValidator {
  async validate(identifier: string): Promise<{ isValid: boolean; pubkey?: string }> {
    try {
      const [username, domain] = identifier.split('@');
      if (!username || !domain) {
        throw new Error('Invalid identifier format. Expected format: username@domain');
      }

      // First try the well-known URL method
      try {
        const wellKnownUrl = `https://${domain}/.well-known/nostr.json?name=${username}`;
        const response = await fetch(wellKnownUrl);
        const data = await response.json();
        
        if (data.names && data.names[username]) {
          return {
            isValid: true,
            pubkey: data.names[username]
          };
        }
      } catch (error) {
        // Fallback to DNS TXT record if well-known URL fails
        console.warn('Well-known URL check failed, falling back to DNS TXT records');
      }

      // Check DNS TXT records
      const txtRecords = await this.queryDNSTxtRecords(domain);
      const nostrRecord = txtRecords.find(record => 
        record.value.startsWith('nostr=') && 
        record.value.includes(`${username}:`)
      );

      if (!nostrRecord) {
        return { isValid: false };
      }

      const pubkey = this.extractPubkeyFromTXT(nostrRecord.value, username);
      return {
        isValid: !!pubkey,
        pubkey
      };

    } catch (error) {
      console.error('DNS validation error:', error);
      return { isValid: false };
    }
  }

  private async queryDNSTxtRecords(domain: string): Promise<DNSRecord[]> {
    // TODO: Implement actual DNS TXT record query
    // For now, simulate with a mock implementation
    return [
      {
        type: 'TXT',
        name: domain,
        value: 'nostr=user1:npub1...',
        ttl: 3600
      }
    ];
  }

  private extractPubkeyFromTXT(txtRecord: string, username: string): string | undefined {
    const nostrPrefix = 'nostr=';
    if (!txtRecord.startsWith(nostrPrefix)) {
      return undefined;
    }

    const records = txtRecord.slice(nostrPrefix.length).split(' ');
    for (const record of records) {
      const [name, pubkey] = record.split(':');
      if (name === username) {
        return pubkey;
      }
    }

    return undefined;
  }
}
