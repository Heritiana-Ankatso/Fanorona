/// <reference lib="webworker" />
import { chooseMove } from './ai';
import type { RuleOptions } from '@fanorona/rules';

export interface AiRequest {
  id: number;
  fen: string;
  options: RuleOptions;
  level: number;
  avoidKeys: string[];
}

self.onmessage = (e: MessageEvent<AiRequest>) => {
  const { id, fen, options, level, avoidKeys } = e.data;
  const result = chooseMove(fen, options, level, avoidKeys);
  (self as unknown as Worker).postMessage({ id, result });
};
