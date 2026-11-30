import type { MytermApi } from '../shared/types';

declare global {
  interface Window {
    myterm: MytermApi;
  }
}

export {};
