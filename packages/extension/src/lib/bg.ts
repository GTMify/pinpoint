import { browser } from 'wxt/browser';
import type { BgMessage, BgResponse } from './messages';

/** Typed request/response to the background worker. */
export async function sendToBg<M extends BgMessage>(msg: M): Promise<BgResponse<M['type']>> {
  const response: unknown = await browser.runtime.sendMessage(msg);
  return response as BgResponse<M['type']>;
}
