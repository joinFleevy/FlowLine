export type * from '../../electron/types';
import type { FlowlineApi } from '../../electron/types';

declare global {
  interface Window {
    flowline: FlowlineApi;
  }
}
