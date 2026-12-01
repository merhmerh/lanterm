import type { LantermApi } from '../shared/types';

declare global {
  interface Window {
    lanterm: LantermApi;
  }
}

export {};
