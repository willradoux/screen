import type { CallInfo } from './types';

/** Quantas pessoas estão na call (o total real, não só os avatares que vieram na lista). */
export function callSize(call: Pick<CallInfo, 'members' | 'memberCount'>): number {
  return call.memberCount ?? call.members.length;
}
